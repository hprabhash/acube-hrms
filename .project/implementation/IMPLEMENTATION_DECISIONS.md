# Implementation decisions

- **Started:** 2026-12-09.
- **Purpose:** every material implementation decision: owner decisions, defaults adopted under the owner's implementation instruction, interpretations and assumptions.
- **Kinds:** `OWNER` (the owner's explicit decision), `DEFAULT` (a recommended default adopted under IMP-001, not an owner decision), `INTERPRETATION` (reading of an existing source), `CHANGE` (changes an existing requirement; needs a versioned addendum).
- **Frozen sources are not edited.** v16, r1–r5 and the owner review package stay unchanged; changes go to addenda in `.project/implementation/addenda/`.

## IMP-001 — Owner implementation instruction (OWNER)

- **Date:** 2026-12-09.
- **Source:** the owner's message "ACUBE HRMS — Autonomous Phase-by-Phase Implementation, TDD, Review and Completion".
- **Decision (owner's words):** "The owner now authorizes you to proceed with implementation across the documented phases, using recommended defaults for unresolved routine decisions. This instruction supersedes earlier `Implementation authorized: NO` restrictions for the implementation scope covered by this task."
- **Boundaries kept (owner's words):** "Do not interpret this instruction as permission to deploy to production, destroy data, change production infrastructure, or perform irreversible operations." No merge into `master` or `develop`; no production migrations; no force-push.
- **Re-issued 2026-12-10:** the owner sent the same instruction again, unchanged, after the 2026-12-09 reboot, and approved starting P10/18. Nothing in authority or boundaries changes; it confirms that phases continue without a stop between them (IMP-006).
- **Consequence:** the r5 "Implementation authorized: NO" lines are superseded for this scope by this instruction. r5 itself is not edited; its §G.8 checklist stays as it is, because the owner did not tick it.

## IMP-002 — U-18 containment visibility

| Part | Kind | Decision |
| --- | --- | --- |
| Q1 | OWNER (given in IMP-001's message) | "Option B — the target of a pending containment request receives no `security.approval_requested` notification, cannot list or retrieve that request, and is excluded from relevant `account_action.requested` audit rows through `listAuditEvents`." |
| Q2 | OWNER (given in IMP-001's message) | "Apply the same Option B visibility rule to `contain_disable`, `contain_revoke_sessions` and `contain_revoke_devices`." |
| Q3 | OWNER (recorded 2026-12-09 during the owner review) | "Refuse filing a containment request when no eligible approver exists." Clear refusal; direct the actor to the v16 §11.17 alternatives; no invented code without documenting and resolving the requirement |
| Q4 | **DEFAULT** (adopted under IMP-001; not an owner decision) | Treat hostile/restricted and legitimate targets the same. Reason: no reliable, documented way to classify a target as hostile at filing time |

- **Open design item (IMP-002a):** the Q3 refusal's classification, reason code, HTTP response, audit and notification behaviour. r5 §F.2 limits recorded refusals to its table and §F.6's `reason` enum is closed; neither covers "no eligible approver". Resolved in an addendum before the account-action functions are written: `.project/security/PROMPT06_IMP002A_CONTAINMENT_ADDENDUM.md` v1 (a DEFAULT, not an owner decision; implemented in unit D7d, IMP-023).
- **Tests:** to be listed in `SECURITY_IMPLEMENTATION_TRACEABILITY.md` when the account-action functions are built.

## IMP-003 — Stage D decisions A1–F5 (DEFAULT)

- **Decision:** the 29 decisions are implemented according to the **recommended dispositions in r5 §G.1**, including their "must change" amendments, as defaults under IMP-001.
- **They are not recorded as owner approvals.** The r5 §G.8 checklist stays blank.
- **A9 (Defer):** stays out of the Stage D database scope as r5 says. The grant-request decision operations are a ROADMAP §4 item 5 obligation for Prompt 07 and will get their own addendum there.
- **B7 (Unresolved):** handled with U-1 (IMP-004).

## IMP-004 — Unresolved questions U-1 to U-17 (DEFAULT, decided per unit)

Each default is recorded with its reasoning when the unit that needs it is implemented. Where r5 gives a recommendation, that recommendation is the starting default.

| ID | Starting default | Basis |
| --- | --- | --- |
| U-4 | No session revocation at enrolment lockout | r5 §C.5 recommendation |
| U-9 | Reject uses approver eligibility (stricter) | r5 A4-2 |
| U-10 | Commit `invalidated`, `invalid_code` and `locked` as the closed list | r5 §F.3 proposal |
| U-11 | Send `Retry-After` on the enrolment-lock 429 | r5 recommendation; `ERRORS.md` |
| U-12 | Accept the documented acceptance-time actor exception | r5 §D.6; 00008 existing behaviour |
| U-17 | Option B: exclude the refusal's target(s) | r5 §E.2a recommendation |
| U-1, U-2, U-3, U-5, U-6, U-7, U-8, U-13, U-14, U-15, U-16 | Decided when their unit is built | No r5 recommendation; each will be recorded as its own IMP entry |

## IMP-005 — Values that have no defensible default (INTERPRETATION)

- D21 lifetimes (decision status P1, P2) and D7 rate-limit numbers (P3, P4) are **not invented**.
- v16 §10 already defines the safe behaviour: `app.security_parameters` ships empty, and a function needing a missing key refuses to run (P20). Tests insert synthetic values.
- ROADMAP §4 item 9: "No numeric limit is enforced until the owner approves values." The rate-limit mechanism (shared counters, trusted-proxy client address) is built and tested with synthetic values; no production numbers are configured.
- HR, attendance, leave, payroll, tax and statutory rules are **business decisions with no defensible default** (AGENTS.md). Slices that need them stay **Blocked** (IMP-007).

## IMP-006 — Phase gates (INTERPRETATION)

- `prompts/16` and the ROADMAP require owner approval after manual testing of each slice.
- Under IMP-001, slices continue without waiting. Each completed slice is marked **"Ready for manual testing"**, never "Approved".

## IMP-007 — Business-rule-blocked slices (INTERPRETATION)

- ROADMAP slices 9 (attendance), 10 (leave), 12 (timesheets), 13 (assets), 15–20 (payroll family, tax, loans, reimbursements, exits, legacy migration) stay **Blocked**: each depends on BR-* decisions that are open in `.project/BUSINESS_RULE_DECISIONS.md`.
- This is a "legal, compliance or business decision that has no defensible default" under IMP-001 §10, and AGENTS.md forbids inventing those rules.

## IMP-008 — Git handling (DEFAULT)

- **Branch:** work continues on `security/threat-model`. It already holds the uncommitted Prompt 06 Stage A–C work (migration 00008, its tests and documents); switching branches would carry those changes along without benefit.
- **Commits:** none for now. IMP-001 allows commits only if "no user changes would be included unexpectedly". The working tree holds 38 modified and many untracked pre-existing files whose commit was never authorized at the Prompt 06 gates, and new work depends on them. Committing only new files would leave commits that do not build on their own.
- **Owner action requested (non-blocking):** authorize committing the existing Prompt 06 Stage A–C baseline, after which implementation commits can be layered on it per unit.

## IMP-009 — Unit D1 design choices (DEFAULT)

- **`user_roles.provenance`:** NULL for an ordinary delegated or approved grant; otherwise only `bootstrap_first_admin` or `bootstrap_second_admin`, the two values v16 names (§11.12 C). No other value is invented.
- **`approved_by` / `approved_role_version`:** both NULL or both set (CHECK), because §11.7 creates them together on approval.
- **NULL `granted_by`:** §11.5 allows it "only inside `platform_create_tenant`". Implemented with an owner-only marker table `app.tenant_creations (tenant_id, xact_id)`; the guard trigger accepts NULL only when the marker row exists for that company in the current transaction. `platform_create_tenant` (unit D6) inserts and removes the marker. Refusal is `ACB04`.
- **`permission_version`:** raised by three statement-level `AFTER` triggers on `role_permissions` (insert, delete, update; transition tables), once per affected role per statement (§11.12 H). A guard trigger on `roles` refuses any other change with `ACB04`, including the owner's. After Codex finding CX-D1-1 the guard requires both the transaction flag and `pg_trigger_depth() >= 2`, so a session cannot forge a bump by setting the flag. A new role always starts at version 1.
- **Already done in 00008 (verified, no change):** `acube_app` holds only SELECT on `roles`, `role_permissions`, `user_roles`, `user_role_branches`; the sqlc writes listed in §11.5 do not exist in `db/queries/`; `app.permission_codes.delegation_policy` and `sensitive` exist.

## IMP-010 — Unit order inside P06-D (DEFAULT)

`admin_grant_user_role` can only be implemented with its approval path, because a grant of a sensitive role must create a `pending` request (§11.7). It therefore moves from D2 to D3, together with `role_grant_requests` and `app.approval_required`. D2 keeps the outcome type, refusal recording, `admin_revoke_user_role`, `admin_set_user_status` and dominance for `admin_revoke_user_sessions`.

## IMP-011 — Unit D2 design choices (DEFAULT)

- **Isolation refusal:** a rights-changing function called outside read committed (D-5) raises SQLSTATE `0A000`. It is a server defect, so it maps to 500 under r5 F.3's "unknown SQLSTATE" rule; no existing ACB code has that meaning.
- **Post-lock actor re-check:** after the company lock, `lock_company_for_change` requires the bound session to be unrevoked and the actor `active`, otherwise `ACB04`. D-5 exists so that checks after the lock see committed data. Without this, an actor disabled by a transaction that committed first could still act, which a test showed (red, then green). The two-connection race was mutation-tested: without the lock both admins end up disabled.
- **Invited targets:** `admin_set_user_status` on an `invited` user raises `ACB04`. v16 §11.1 says it "cannot change users in status invited"; r5's closed conflict list has no code for it.
- **Interim protected reactivation:** reactivating a protected target (§11.13) raises `ACB04` until unit D7 adds the request workflow, which then returns `pending`. The function never reactivates a protected target directly.
- **`user.action_refused` entity:** `entity_type = 'user'`, `entity_id` = target when a target exists; otherwise `entity_type = 'role'`, `entity_id` = role (r5 D.8 requires one of the two).
- **Notification recipients:** `security.action_refused` goes to active admin-equivalent users other than the actor and the target (U-17 default Option B, IMP-004). `security.access_removed` goes to every active admin-equivalent user, as r5 E.2 states; the actor is not excluded, because r5 does not exclude them. Recipient sets are computed after the change, under the company lock.
- **`user.disabled` / `user.enabled` details:** `{}`. r5 D.8 says these keep the contract operations' behaviour; the contract's free-text `reason` on `disableUser` is not stored by the database (v16 §11.1 signature has no reason, and D.8 prohibits free text). Recorded as KL-6.
- **D-3 with no admin at all:** read literally ("refuses any change that would leave no active admin-equivalent user, without exception", §11.14), so a company that somehow has no active admin-equivalent user cannot revoke or disable anyone through these functions.
- **Typed-result queries:** sqlc cannot expand a composite-returning function in `FROM`, so the queries select `(o).field` from a subquery fenced with `OFFSET 0`, which guarantees one execution.
- **Audit names:** each name moves to the reserved list in the unit that adds its database writer (`check-audit-actions.mjs` fails on a reserved name with no writer): D2 moves `user.role_revoked`, `user.disabled`, `user.enabled`; D3 `user.role_granted`; D5 `user.invited`.
- **Security notification catalogue:** `app.security_notification_types` holds r5 E.2's 11 types and fixed titles, so writers cannot invent a type or title.

## IMP-012 — Unit D3 design choices (DEFAULT unless stated)

- **One admin-equivalence definition:** `app.admin_equivalent_without` became `app.admin_equivalent_change(user, skip_grant, add_role, add_all_branches)`. It answers the same question with one grant removed (D-3) or one role added (Trigger A), so there is still a single definition.
- **Grant triggers (11.12 A, grant case):** `app.grant_approval_triggers` returns the sorted list of triggers that apply. A: the target is not admin-equivalent now and would be. B and C: the target would gain a sensitive `may_assign` or `use` code in a scope its current grants do not cover. Approved-but-inactive grants count as held (11.14), and widening to another branch or to all branches counts as a gain (test added after CX-D3-1). The role-edit case of v16's `app.approval_required` belongs to unit D4.
- **Requests:** `role_grant_requests` stores a snapshot: target email, role version, sorted `use` codes, sorted branches and triggers. It is immutable apart from its single decision (`ACB05`); RLS applies, and the runtime role has `SELECT` only. `user_role_id` is a historical reference with no foreign key, because the grant may later be revoked. `invalidation_cause` uses r5 D.8's enum.
- **Gated grant needs a verified session:** a request that would be pending from a session without two-step verification raises `ACB04`. v16 §11.7 lists "session two-step verified" as a condition; r5's closed refusal list has no code for it.
- **Approver and rejecter:** an active admin-equivalent user with a verified session, neither the requester nor the target, gets refused `approver_ineligible`. For rejection this is the U-9 default (IMP-004): v16's "any active admin-equivalent user other than the requester" is tightened to match approval.
- **Cancel:** the requester only. Anyone else gets `ACB04`, not a recorded refusal, because r5 F has no refusal code for it.
- **Order at approval:** lock → request `FOR UPDATE` and permission (`ACB04`) → approver rules (refused) → state (conflict `request_invalidated` / `already_decided`) → caller version (`ACB06`). Then come the re-checks (role version, requester active plus `use` of `access.roles.assign` plus D-1 plus D-12, target `active`/`invited`, branches). A failed re-check returns `invalidated`, with the request id and the cause, and is committed (U-10 default). After that, a target that already holds the role gets conflict `no_change`.
- **Requester re-check without session state (CX-D3-2, not applied):** the requester's entitlement is re-checked from stored grants only. v16 §11.7 lists the approval re-checks exactly (active, D-1, D-12, `use` of `access.roles.assign`). The requester is not acting at approval, so no requester session is in play; the verified-session requirement applied when they made the request.
- **Role change invalidates at once:** statement triggers on `role_permissions` (INSERT, DELETE, UPDATE, using old and new role ids) mark that role's pending requests `invalidated:role_changed`, with actor `system` (r5 D.3 #5).
- **Notifications:** `security.approval_requested` goes to admin-equivalent users other than the requester (v16 §11.7 "Admin-equivalent users are notified"). On approval, `security.approval_decided` goes to the requester, the target **and** the other active admin-equivalent users, as v16 §11.7 says; the approver is excluded as the actor. r5 E.2 #2 lists only the requester and the target. The union satisfies both, and R-DEL-1 names admin notifications as the detective control for one person holding two admin accounts. Recorded as KL-8 for owner confirmation. On rejection, only the requester and the target are notified (r5 E.2 #2; v16's reject row names no recipients).
- **Protected target (11.13):** a pending grant request for the user now counts. D7 adds the other pending request kinds.
- **Reason length:** 1–500 characters after trimming (U-6 default), else `22023`.
- **Audit names:** `user.role_granted` moves to the reserved list; `role_grant.requested/approved/rejected/cancelled/invalidated` are database-only (`DATABASE_ONLY` in `check-audit-actions.mjs`). On approval, `user.role_granted` names the approver as actor and carries the request id; `granted_by` on the grant stays the requester.

## IMP-013 — Unit D4 design choices (DEFAULT unless stated)

- **Signature:** `admin_request_role_change(role_id, expected_version, proposed)`. v16 §11.12 B names `(role_id, proposed)`. The expected version is added because r5 A5-2 requires the parsed `If-Match` version to be passed to the database and compared under the company lock (`ACB06`). A missing version is `ACB06` too; the handler answers 428 before calling.
- **Order on request:** binding → set validation (`22023`) → company lock → role in company and `use` of `access.roles.assign` (`ACB04`) → expected version (`ACB06`). Then the recorded refusals: D-2 (holds the role, any grant), D-12/A2 (no all-branch assignment scope), D-8 (effective `may_assign`, two-step rule included, for every added or removed pair's code), D-3 (no active admin-equivalent user would remain). Then conflict `no_change`, then gating.
- **Gating (11.12 A, edit case):** A if any holder, including an approved-but-inactive one, would become admin-equivalent. This is judged by the single definition `admin_equivalent_change`, which now takes a hypothetical edit (`p_edit_role`, `p_edit_set`). B and C if the edit adds any sensitive `may_assign` or `use` pair; these need approval even with no holders, because "the role definition itself" is affected. A mixed edit is one all-or-nothing request, and the old set stays in force while it is pending (r5 A3).
- **Validation of `proposed`:** a JSON array of objects with exactly `code` and `kind`, `kind` `use` or `may_assign`, and a tenant `admin_assignable` code, with no duplicates; otherwise `22023` (422). It is stored sorted by code then kind (r5 D.8 "pairs"), with `added` and `removed` stored alongside.
- **Version step:** an edit that both removes and adds runs a DELETE and an INSERT, and each statement-level trigger raises `permission_version` by one, so a single edit can raise it by 2. MERGE fires both statement triggers too; this was checked on PostgreSQL 19. r5 requires only that the version increases; `old_version` and `new_version` record the actual values.
- **Approval order:** lock → request `FOR UPDATE` and permission (`ACB04`) → role row read (r5 A4-4) → approver rules (refused `approver_ineligible`: not the requester, admin-equivalent, verified session, no grant of the role) → state conflicts → caller version (`ACB06`, request stays pending) → A8 safety net (role version differs from base: `invalidated`, cause `version_changed`, committed, actor the approver, U-10 default) → requester inactive or without `use` of `access.roles.assign` (`invalidated`, `requester_not_entitled`) → requester's D-12 and D-8 (recorded refusals, as r5 F.2 lists them; the request stays pending) → D-3 → apply.
- **Not re-checked at approval:** D-2 for the requester. v16 §11.12 B lists the approval re-checks as "D-3, D-8 and the requester's rights"; D-2 is a request-time rule, and the approver is a second person who does not hold the role.
- **D-3 at approval is unreachable** while the approver rules hold: the approver is an active admin-equivalent user who holds no grant of the role, so the edit cannot remove their admin-equivalence. The check is kept as written in v16.
- **Applying:** under the lock, other open change requests for the role are invalidated by the actor before the write (cause `other_request_approved` on approval, `version_changed` when applied at once). The `role_permissions` statement triggers then raise the version and invalidate open grant requests (actor `system`, as D3). `invalidated_request_ids` lists both kinds, sorted. A direct change (a migration, 11.12 H) invalidates open change requests with cause `version_changed` and actor `system`.
- **Decided-by:** set for approved and rejected requests only. Cancelled and invalidated requests have none (r5 A5-4). D3 grant requests record the invalidating approver, and their contract is deferred (r5 A9).
- **Rejection reason (U-6 default):** 1–500 characters after trimming, with no control character other than a line feed. It is stored as given. The same rule now applies to grant-request rejection (shared `app.valid_decision_reason`; test 20 updated).
- **Notifications:** `security.approval_requested` goes to admins other than the requester. `security.approval_decided` goes to the requester on approve or reject (r5 E.2 #2). `security.access_removed` goes to the active admin-equivalent users whenever an applied edit removes a pair (r5 E.2 #3, "rights removed"), whether at once or on approval.
- **Results:** applied at once → `done` with the role id; pending → `pending` with the request id; approve, reject and cancel → `done` with the request id.
- **Invalidation helpers filter by tenant (CX-D4-1):** the D3 and D4 trigger helpers take `[tenant_id, role_id]` pairs. Role ids are globally unique, so this is defence in depth.

## IMP-014 — Unit D5a design choices (DEFAULT unless stated)

- **Split of D5:** D5a (revocation and the open-invitation index, fully specified by r5 Part B), D5b (issue and re-issue), D5c (acceptance re-checks).
- **Branch scope of the invitee (r5 B2-1 step 3):** the branch of the invitee's employee record on the company's business date, the rule `app_update_employee` uses (`app.user_employee_branch`). An invitee with no employee record, or no position in effect, has no branch, and only a caller holding `use` of `employees.invitations.create` for all branches covers it. Otherwise `ACB04`, identical to "absent".
- **Order:** company lock → user in company, permission, branch scope (`ACB04`) → not self (`delegation_self`) → dominance (`not_dominant`, effective and latent rights; approved-but-inactive grants are `user_roles` rows) → bootstrap provenance (conflict `bootstrap_invitation`) → open invitations `FOR UPDATE` (conflict `invitation_not_open`). Refusals come before any invitation state is read (r5 B2-2).
- **Expired invitations (CX-D5a-1):** revocation answers `invitation_not_open` for an expired invitation and changes nothing, as r5 B5 states. Such an invitation still occupies the one-open-invitation slot, because expiry cannot be part of the partial index predicate. Issuing a new invitation (D5b) must therefore revoke every unaccepted, unrevoked invitation, expired ones included, before inserting; D5b carries a test for this.
- **Result:** `done` with no result id (the operation answers 204).
- **Migration on existing data:** if a database already holds two unaccepted, unrevoked invitations for one user, creating `invitations_one_open_idx` fails and the migration stops. No data is changed automatically; an operator must resolve the duplicates. 00009 is unreleased and runs only on local test databases.

## IMP-015 — Unit D5b design choices (DEFAULT unless stated)

- **Mailer key store (OWNER decision 2026-12-07, `.project/BUSINESS_RULE_DECISIONS.md`):** `app.mailer_keys` is owner-only, ships empty, and every token writer fails closed with `ACB02` while no key is active; tests install a synthetic key. *Defaults within it:* columns modelled on `app.assertion_keys` (`kid`, `public_key` in binary form, `active`/`retired`, at most one active); owner-only `install_mailer_key(kid, armored)` accepts only an ASCII-armored PGP **public** key that pgcrypto can parse and encrypt to, and refuses any text containing "PRIVATE KEY" (`22023`); `retire_mailer_key(kid)`; internal `mailer_encrypt(plain)`. No runtime role can read the table or call these functions.
- **Synthetic test key:** generated once with `gpg` for tests; only the public half was kept (`db/tests/_mailer_key.sql`), so no private key is stored in the repository and no test payload can be decrypted. The tests prove the payload's key id equals the active key's, and observe the plaintext handed to the encryption helper through a test-only wrapper that keeps only its hash (CX-D5b-2).
- **Payload:** the plaintext is the token alone (r5 E.3 #1: "Invitation token (encrypted)"). Kind `invitation`. The recipient address is not in the payload; the mailer will read it with the row (Prompt 07, U-1).
- **Signature and result:** v16 §6 exactly, `admin_issue_invitation(user_id, email, display_name, expires_at) returns uuid` (the invitation ID). r5 F lists no typed result for this function, so every failure raises, and dominance and bootstrap failures on re-issue are the generic `ACB04` (r5 F.1: "every other failure keeps the existing generic error behaviour"). No `user.action_refused` row is written for it, because r5 D.8 fixes that row's `operation` list.
- **Order:** company lock → permission (`ACB04`) → expiry present, in the future and within `invitation_max_seconds` (`22023`; `ACB02` while the parameter is unapproved, KL-3) → active mailer key (`ACB02`). New account: all-branch scope (`ACB04`), then email and name shape (`22023`), then the insert; a duplicate email in any company (global `lower(email)` index) is caught and raised as `ACB04`, the same error as every other failure (v16 §6 line 344). Re-issue: the user in the company, `invited`, and in the caller's branch scope (`ACB04`) → same email (case-insensitive) and name when given (`22023`; after the scope check so unscoped callers learn nothing) → dominance over effective and latent rights and no bootstrap grant (`ACB04`).
- **Email and name rules:** trimmed; email at most 320 characters, one `@`, no whitespace or control characters; display name 1–200 characters without control characters (the `users` table's own limits).
- **New account scope:** v16's signature has no employee parameter, so a new account has no employee record and only a caller with all-branch `use` of `employees.invitations.create` can create one (KL-10). *Amended by D-05 (2026-12-20, Z-07, 00110): `app.admin_invite_employee` sends an employee's first invitation for any holder covering the employee's branch; `admin_issue_invitation` with no user (a free-standing account) is unchanged.*
- **Re-issue revokes every unaccepted, unrevoked invitation, expired ones included** (CX-D5a-1 obligation), writing `user.invitation_revoked` with `cause reissue` when there was one.
- **`user.invited`** moves to the database-reserved list. Details (D.8 says only "existing behaviour"; the contract defines none): `invitation_id`, `expires_at`, `account_created`. No email or token.
- **No notification** for issuing an invitation (r5 E.2 lists none).

## IMP-016 — Unit D5c design choices (DEFAULT unless stated)

- **Where:** `app.recheck_invitee_grants(tenant, user)`, called by both acceptance functions under the company lock, after the invitation is re-read and locked (company row, then invitation row, v16 §11.12 D) and before activation. Both functions are otherwise unchanged from 00008; the 00009 teardown restores the 00008 bodies verbatim.
- **Scope:** every grant of the invitee except bootstrap-provenance grants, which v16 §11.11 handles with its own acceptance checks (unit D6).
- **Checks per grant (v16 D-4, D-12, §11.7, §11.12 A and C):**
  - D-4 for the granter: active, not the invitee, `use` of `access.roles.assign` with D-12 scope for the grant's branches, `may_assign` for every code of the role. Read for the named granter, without the bound-session two-step rule, which concerns a live session.
  - §11.12 A: the approval triggers the grant would raise now, judged against the user's other current grants without this one (`grant_approval_triggers(…, p_skip_grant)`; `grant_gains_sensitive` gained the same argument). Two grants that are admin-equivalent only together therefore both raise Trigger A (CX-D5c-1 assessed; test added).
  - For an approved grant: the role's version equals the approved version, the approver is still an active admin-equivalent user, and the approved request names this user, email (case-insensitive), role, requester and branch scope.
- **Outcome:** a grant is kept when D-4 holds and it raises no trigger now or holds a valid approval. Otherwise it is deleted (`user.role_revoked`, D-6 fields plus `reason: acceptance_check_failed` and the approved request's ID when there was one). If the grant needs approval now and was approved, or passed D-4, a new `pending` request from the original requester replaces it (`role_grant.requested`; `security.approval_requested` to active admin-equivalent users other than the requester and the invitee). Otherwise the admins receive `security.grant_removed_at_acceptance` (r5 E.2 #4).
- **Approved grant that fails D-4 and needs no approval now (CX-D5c-3):** removed with the ordinary outcome and notification. It no longer needs an approval, and its granter is no longer entitled.
- **Replacement request for an ineligible requester (CX-D5c-4):** v16 §11.12 D says a failed gated grant "is replaced by a new pending request", so it is created even when the original requester is now disabled or no longer entitled; `admin_approve_role_grant` then invalidates it (`requester_not_entitled`). It is created by the system at acceptance, without the requester's two-step session.
- **Order and stability (CX-D5c-2):** grants are checked in ID order, and the pass repeats until it removes nothing, so no kept grant relies on a grant removed after it was checked. Each grant is removed, audited and notified at most once.
- **Actor:** every event written during acceptance names the invitee (U-12).

## IMP-017 — Unit D6a: company creation and the default role set (DEFAULT; owner confirmation pending, KL-11)

- **Default role set:** no owner-approved, code-level mapping of the matrix roles to permission codes existed (00008 created `app.default_roles` neither as a table nor as data, although v16 §11.10 names it). The seed is derived conservatively from `docs/product/ROLE_PERMISSION_MATRIX.md` §4 and §5a:
  - Eight roles (employee, people_manager, project_manager, hr, payroll, finance_viewer, it_admin, org_admin), all created as system roles.
  - `requires_two_step` for org_admin, hr and payroll, as BR-SEC-001 states (finance_viewer is not on that list; CX-D6a-3 assessed).
  - Sensitive `use` rights only for hr, org_admin and finance_viewer, the three roles the matrix's "second approver" text says need approval with the defaults.
  - `may_assign`: org_admin holds every tenant code (matrix §5a); no other role holds any. Sensitive assignments still raise D3's approval triggers, and self-grants are refused (CX-D6a-1 assessed).
  - Billing view/manage for org_admin and view for finance_viewer (BR-PRJ-001).
  - The exact contents are pinned in test 25, as v16 §11.10 requires.
- **`platform_create_tenant(token, name, legal_name, slug, prefix, timezone, admin_email, admin_display_name)` returns the company ID.** The checks and steps run in this order:
  1. A verified platform session (ACB04).
  2. The input shape (22023).
  3. `invitation_max_seconds` and an active mailer key (ACB02).
  4. The company is created. A slug or prefix already in use raises the database's 23505; this reveals only platform-level names.
  5. Default settings, the employee ID sequence and the default roles.
  6. The first admin, created as `invited`. An email already in use in any company gives the generic ACB04.
  7. The first admin is recorded in `tenants.first_admin_user_id` and `first_admin_email`.
  8. `org_admin` is granted with `granted_by` NULL under the `app.tenant_creations` marker (current transaction and company only; deleted straight after) and provenance `bootstrap_first_admin`.
  9. The invitation, whose token is written only to the encrypted outbox (kind `first_admin_invitation`).
- **Audit:** the tenant log gets `user.invited` and `user.role_granted` with actor P (`actor_type platform`, `details.platform_admin_id`). The platform log gets `platform.tenant_created`.
- **First-admin acceptance:** `recheck_invitee_grants` keeps a `bootstrap_first_admin` grant only when all of these hold:
  - the user is the company's recorded first admin;
  - the current email equals `first_admin_email` (case-insensitive);
  - `granted_by` is NULL;
  - the role is the system org_admin role.
  Any other bootstrap-first-admin grant is removed and audited, and the admins are notified. A changed email is refused, failing closed (CX-D6a-2 assessed); recovery goes through the platform re-issue rules.

## IMP-018 — Unit D6b: first-admin re-issue (DEFAULT unless stated)

- **`platform_reissue_first_admin_invitation(token, tenant_id)` follows v16 §11.10.** Order:
  1. A verified session (ACB04).
  2. `first_admin_reissue_min_seconds` (D21) and `invitation_max_seconds`. Both raise ACB02 until the owner approves them; no value is invented.
  3. An active mailer key (ACB02).
  4. Lock the company row, then the first admin's user row.
  5. Every condition of v16 §11.10. Any failure gives the generic ACB04, so the platform learns nothing about the company's state.
- **The interval** is measured from the last re-issue. Before the first re-issue there is no wait, because v16 measures only "since the last re-issue".
- **Revocation** covers every unaccepted, unrevoked invitation of the first admin, including expired ones (the same rule as D5b, CX-D5a-1).
- **The notice:** `first_admin_notice` carries no token (E1). Its content is undecided (U-13), so the outbox row holds only a fixed marker, `{"notice":"first_admin_invitation_reissued"}`, encrypted to the mailer key (KL-12).
- **Audit names (r5 D.3 #30, platform log #1):** `first_admin.invitation_reissued` is reserved as a database-only name, and `platform.first_admin_invitation_reissued` is listed as database-only in the audit check. Neither name is in the contract.
- **Audit details:** the r5 D.8 keys only. No separate `user.invitation_revoked` row is written; the re-issue event lists the revoked invitations.

## IMP-019 — Unit D6c: the second administrator (v16 §11.11, §11.12 G); DEFAULT unless stated

- **Tables.**
  - `second_admin_requests` follows v16, plus two columns:
    - `recipient_user_id`, set at the request for a reused pending account and otherwise at fulfilment;
    - `closed_at`, the time a request reached a final status.
  - A partial unique index allows one `open` or `fulfilled` request per company.
  - A trigger keeps the email, display name and times immutable, allows only v16's status moves, and refuses deletion (ACB05).
  - `acube_app` may only read the table, under company RLS.
  - `app.bootstrap_authorizations` is owner-only and is used or voided exactly once.
- **Platform log (U-2, U-3 defaults; no owner decision; KL-15).**
  - The platform row for fulfilment (`platform.second_admin_fulfilled`) records only the request ID and the company. r5 §D.4/§D.5 keeps this stricter rule against v16's "both logs" sentence.
  - No platform names are added for request, cancellation, expiry, acceptance or void.
- **Request and cancellation.**
  - The caller is the sole active admin-equivalent user with a two-step-verified session, and the company is active.
  - The parameter `second_admin_request_seconds` must be set (ACB02 otherwise).
  - Every refusal is the generic ACB04. These functions are not in r5 F.2's refusal-record list.
  - A taken email is accepted only for an eligible pending account. The request then stores that account's own email.
  - Cancellation applies only to an `open` request. A `fulfilled` request is governed by its invitation's expiry; v16 does not say what cancelling it would do to the grant and invitation (KL-13).
- **Fulfilment.**
  - Every v16 re-check runs under the company lock.
  - In addition, fulfilment refuses when `org_admin` no longer equals the seeded default. Acceptance would fail on the same check, so refusing early avoids a cycle that cannot complete. This is stricter than v16, not a new right.
  - The grant records the requester as `granted_by` (the guard trigger requires a granter). The invitation records the requester as `invited_by_user_id`.
  - The tenant log gets `second_admin.fulfilled` and `user.role_granted`, both with actor P, so the grant has the same trail as D6a's. No `user.invited` row is written.
  - The requester is notified (r5 E.2 #6).
- **Acceptance (`recheck_invitee_grants` now takes the invitation ID).** All seven v16 checks are applied to the request, invitation and authorization exactly:
  - the company is active;
  - the requester is active and is the only active admin-equivalent user;
  - the invitee is the recipient, with the same email;
  - the request is `fulfilled`, for this invitation;
  - `org_admin` equals the seeded default at the recorded `permission_version`;
  - the platform admin who fulfilled it is still active;
  - the authorization is unused and not void.
  - **On success:** the authorization is marked used, and the request becomes `completed` (`second_admin.completed`, actor the invitee, U-12).
  - **On failure:**
    1. The grant is deleted (`user.role_revoked`, `reason acceptance_check_failed`).
    2. A `pending` role-grant request from the requester replaces it, with the triggers computed now. Admins get `security.approval_requested`.
    3. The request becomes `void` (`second_admin.voided`, actor S, cause `acceptance_check_failed`), and the account still activates.
- **Lazy expiry.**
  - `app.expire_second_admin_requests` runs under the company lock in request, cancellation and fulfilment.
  - An `open` request past `expires_at` becomes `expired`. A `fulfilled` request whose invitation passed its expiry unaccepted becomes `void`.
  - When the calling function refuses, its expiry step is rolled back with it. The platform list filters out expired requests, so a refused fulfilment hides nothing. A Prompt 09 job may run the same step.
- **Void on invitation expiry.** These steps run together:
  - The request and its authorization are voided.
  - The grant is deleted (`user.role_revoked`, `reason invitation_expired`, actor S).
  - The expired invitation is kept but given `revoked_at`. The one-open-invitation index (D5a) would otherwise stop the next cycle's invitation, although v16 says the row "stays as it is" (KL-14).
  - No `user.invitation_revoked` row is written, because r5's cause list has no value for this; `second_admin.voided` names the invitation.
- **Pending account.** Reuse requires every v16 condition: the same company; status `invited`; no credential, authenticator, Google link, grant or open invitation; and an earlier request of this company, now `void` or `expired`, that named the account. Fulfilment re-checks all of these.
- **D5b amendment.** The ordinary re-issue (`admin_issue_invitation`) refuses any user who was a second-admin recipient. v16 §11.11 says that invitation is never re-issued.

## IMP-020 — Unit D7a: the sticky `recovery_protected` flag (v16 §11.16 A, §11.13); DEFAULT unless stated

- **Column.** `users.recovery_protected boolean NOT NULL DEFAULT false`. No runtime role may write it; the column is changed only by owner functions and triggers.
- **Setting (v16 §11.16 A).** The flag is set whenever the user's effective rights make them protected: admin-equivalent, or any sensitive `use` or `may_assign` right, through an active grant or an approved grant not yet active (an invited user). A pending request never sets it.
  - Statement-level `AFTER INSERT` and `AFTER UPDATE` triggers on `user_roles` and `role_permissions` mark the holders affected by the statement.
  - A statement-level trigger on `app.permission_codes` re-marks every user, because reclassifying a code as sensitive can protect anyone.
  - Deletes need no trigger: removing rights never sets the flag, and the flag is not cleared by removal.
  - 00009 backfills the flag for every user protected at migration time.
- **Never cleared,** not even by the owner role, except under the owner-only marker `app.protection_clearings` for the current transaction. Only the approved `clear_protection` action (unit D7b) inserts the marker, the same pattern as `app.tenant_creations` (IMP-017).
- **`is_protected_target`** (v16 §11.13): protected by rights now, a pending gated request for the target, or the flag. `app.rights_protected` keeps the rights-only test for `clear_protection`'s precondition.

## IMP-021 — Unit D7b: account actions, recovery restrictions and canonical digests (v16 §11.13, §11.16 B–E, §11.17); DEFAULT unless stated

- **Digest encoding (§11.16 E).** One field is a one-byte tag, a 4-byte big-endian length, then the bytes; a null is tag `0x00` with length 0. Tags defined here:
  - `0x01` UTF-8 text;
  - `0x02` binary;
  - `0x03` signed 8-byte big-endian integer;
  - `0x04` boolean (one byte).
  Counts precede the triple list and the Google-link list, so variable-length lists cannot run into the next field. Text sorts use the `C` collation. The test vector for the field encoding is in test 29; the Go side (Prompt 07) must reproduce it.
- **Two digests.** Version byte `0x01` is the §11.13 target digest: the triples, status, lowercase email, authenticator state and factor identity, the Google links, the password and authenticator locked-until times (Unix seconds, as §11.16 E states; two values within one second encode the same, CX-D7-2), and `recovery_protected`. Version byte `0x02` is the grant-approval account digest.
  - §11.16 B lists the account digest's fields as status, email, authenticator state and Google link. §11.16 E's ordered list starts with the triples for both digests. The account digest follows B and omits the triples, because a grant approval creates its grant before it records the decision, so a digest with triples would always differ at approval.
  - The factor table has no ID column; the factor's creation time (Unix microseconds) identifies it. A re-enrolment creates a new row and so a new identity.
- **Grant approvals bind the account digest (§11.16 B).** A trigger on `role_grant_requests` computes `account_digest` when a row is written, whatever the writer supplies, and refuses any change to it. Approval of a request whose target's account digest changed is refused with ACB04 and writes nothing. r5's cause list (D.8) has no value for this, so the request stays pending until it is rejected or cancelled (KL-17).
- **Permission codes (§11.13 "the action's permission code").** `reactivate` and `clear_protection` use `users.manage`, the code of the status change. `change_email`, `reset_authenticator` and `unlink_google` have no approved code: v16 §11.13 makes Prompt 07 add them with the owner. Until then they fail closed with ACB02 (KL-18). The containment actions are unit D7d. *Amended by D-03 (2026-12-20, Z-05, migration 00108): the three use `users.recovery.manage` ("Recover user accounts", sensitive, Organization admin by default, branch-scoped through `app.current_user_covers_user`). `change_email` names exactly one address (trimmed; the Step B format) that no user holds; a taken address is the same 22023 as a malformed one, given only after the permission, self and dominance checks (sign-in emails are unique across companies, as for invitations). An invited target is ACB04 (send a new invitation). Each recovery ends the target's sessions and trusted devices; an email change also voids unused reset links, notifies the new address (`security.email_changed`, mandatory email) and queues `email_changed_notice` to the old address (only while a mailer key is active, as `app.notify` does); the others notify `security.authenticator_reset` or `security.google_unlinked`. Audited as `user.email_changed`, `user.authenticator_reset`, `user.google_unlinked` with the request id.*
- **Request (`admin_request_account_action`).** Under the company lock: the target and permission (ACB04), then the recorded refusals `delegation_self`, `not_dominant` and `restricted_actor` (§11.17). A no-op is `conflict no_change` (§11.17: refused). `clear_protection` while the target is protected now is refused with ACB04. An unprotected target is executed in the same transaction; a protected one gets a pending request with the §11.13 digest, `account_action.requested`, and `security.approval_requested` to active admin-equivalent users other than the actor and the target (U-18 Option B, owner decision, for every action).
- **Approval.** Order: company lock, request `FOR UPDATE`, the permission (ACB04), the approver (`approver_ineligible`), a restricted approver (`restricted_actor`), status (`conflict`), the supplied digest equal to the stored one (ACB06, a stale view), the current digest equal to the stored one (otherwise the request is invalidated with `digest_changed` and the outcome commits). Then the requester must still be active, hold the code, dominate the target and not be restricted for it, and for `clear_protection` the target must not be protected now; otherwise ACB04. r5 has no invalidation cause for these. The action executes in the same transaction and the requester is told (`security.approval_decided`, r5 E.2 #2).
- **Rejection** follows the role-change reason rule (U-6 default, 1–500 characters) and is audited with the reason. **Cancellation** is for the requester only.
- **Execution.** A recovery action adds the actor's restriction row before it changes anything. The baseline is the target's `credential_epoch` at the first row of the active set, copied by later rows. Every other open gated request for the target is then invalidated with cause `recovery` (§11.16 B): role-grant requests and account-action requests. `clear_protection` clears the flag under D7a's marker and is not a recovery action.
- **`admin_set_user_status`.** Reactivation always goes through the workflow (§11.13 "No other path"). For an unprotected target it executes at once and adds a restriction row (§11.17: every successful recovery counts). This replaces D2's interim refusal (IMP-011).

## IMP-022 — Unit D7c: restricted-actor bars (v16 §11.17); DEFAULT unless stated

- **Where the bars are.** Each bar runs under the company lock in the function it guards, and refuses with the recorded refusal `restricted_actor` (r5 F.2): one `user.action_refused` row and `security.action_refused` to active admin-equivalent users other than the actor and the target (U-17 default B).
  - `admin_set_user_status`: disabling the target. Reactivation goes through the account-action workflow, which has its own bar (D7b).
  - `admin_revoke_user_sessions`.
  - `admin_grant_user_role`: a gated grant (Triggers A–C) for the target. A non-gated grant stays allowed: §11.17 bars "a gated change".
  - `admin_approve_role_grant`: a restricted approver.
  - `admin_request_role_change` and `admin_approve_role_change`: a gated edit of a role that a target the caller is restricted for holds, active or approved-but-inactive (§11.17 "role edits affecting the target"). The record names the role, because an edit has no single target.
  - The account actions: request, approval and `clear_protection` (D7b).
- **At approval, a restricted requester.** A requester who became restricted for the target (or for a holder of the role) after filing invalidates the request with cause `requester_not_entitled`, alongside the other entitlement checks. This uses r5's existing cause.
- **Not barred, because §11.17 does not list them:** revoking roles and revoking invitations. Both remove access.
- **Bars with no code path:**
  - Invitations and their acceptance: only a user in status `invited` is invited, and no function returns a user to `invited`. Restriction rows arise only from recovering a disabled or active account. So an invitee is never the target of a restriction row.
  - Trusted-device revocation by an administrator: no such function exists yet. The design's Prompt 07 handler must apply the bar when it is added (KL-19). *Amended by Z-05 (2026-12-20, 00108): `app.admin_revoke_user_devices` now exists (`DELETE /users/{userId}/trusted-devices`, users.manage, not self, dominance) and refuses a restricted actor with `restricted_actor`.*
- **Tests.** In test 19, `op`'s earlier reactivation of `emp` now makes `op` restricted for `emp` (D7b). The test asserts the row exists, then clears it as the owner in place of the D7e clearance, so its remaining D2 checks still run.

## IMP-023 — Unit D7d: containment by a restricted actor (v16 §11.17; U-18); DEFAULT unless stated

- **Owner decisions applied:** U-18 Q1 and Q2 (Option B for all three actions) and Q3 (refuse filing when no eligible approver exists). Q4 (treat targets the same) is a DEFAULT (IMP-002).
- **Q3 reporting:** the IMP-002a addendum v1 (DEFAULT): a recorded refusal with the new reason value `no_eligible_approver`, added to `app.record_refusal`'s closed list. No event, notification or permission code is added.
- **Who files.** Only a restricted actor may file `contain_disable`, `contain_revoke_sessions` or `contain_revoke_devices`; anyone else is refused with ACB04, because they may act directly. The usual request checks run first: lock, `users.manage`, self, dominance.
- **Permission code.** The containment actions use `users.manage`, the code of the direct disable and session-revocation functions they replace. No new code.
- **Always pending.** A containment request always needs approval, whether or not the target is protected (v16 §11.17 "approved by another user"). It is bound to the full 11.13 digest, like the other account actions.
- **Pending clearance.** Filing and approval are refused with ACB04 while the target has a pending clearance attempt whose window has not ended; r5 has no code for this. An attempt past its `expires_at` no longer counts, even before the lazy expiry of unit D7e marks it `expired`.
- **Clearance tables created early.** `authentication_events` and `clearance_attempts` are created in this unit, because containment reads them. They are owner-only, guarded (immutable; an attempt only closes once), and have composite tenant foreign keys. Unit D7e adds their writers. The authentication-event columns (`session_id`, `method`, `qualifies_for_clearance`, `occurred_at`) are this decision's reading of v16 §11.17 Step A.
- **Approval.** The D7b approval path applies: the approver must have `users.manage`, pass `current_user_may_decide_grant` (active, all-branch admin-equivalent, verified session, neither requester nor target) and not be restricted for the target (`restricted_actor`, the D7c bar). The requester's own restriction is expected, so it does not invalidate a containment request. `contain_disable` keeps D-3 (`delegation_last_admin`).
- **Execution.** It is attributed to the requester, like the other account actions:
  - `contain_disable`: disables the user and revokes its sessions and trusted devices, with `user.disabled` and `security.access_removed`, like the direct path;
  - `contain_revoke_sessions`: `user.sessions_revoked` with the count;
  - `contain_revoke_devices`: audited by `account_action.approved`, because the device event names are application-only.
- **Disabling a user who is not active:** conflict `no_change` at filing; at approval the action does nothing.
- **Option B for audit reads.** A restrictive `SELECT` policy on `audit_events` hides from the bound user:
  - the user's own containment `account_action.requested` rows, permanently rather than only while pending, so that the policy reads no table and cannot be used to learn whether a request is pending;
  - the user's own `no_eligible_approver` refusals.
  The expression is inline, so `acube_app` gains no function grant. Listing and detail functions for requests do not exist yet (KL-21).
- **Tests:** `db/tests/31_containment.sql`; mutations M1–M12.

## IMP-024 — Unit D7e: recovery clearance Step A (v16 §11.17); DEFAULT unless stated

- **Where Step A runs.** `auth_complete_two_step` (TOTP) calls `app.start_clearance` after its checks 1 and 2 and after the session exists, under the company lock it already holds. The recovery-code path and trusted-device sign-in never qualify: v16 check 2 needs the TOTP assertion's `cv`, and a trusted device skips the challenge.
- **Check 3.** The sign-in `cv` and the factor's `confirmed_epoch` must both be at most the active set's `baseline_epoch` (`add_recovery_restriction` gives every row of a set the same baseline).
- **Missing `email_verification_seconds` (D21, owner value pending).** Step A records nothing and the sign-in succeeds. Clearance fails closed, without locking a restricted user out. Unit D7f refuses Step B with ACB02 for the same reason.
- **The attempt.** It holds the active set, `email_changed_by_recovery` (a `change_email` restriction is in the active set), the user's `credential_epoch` and the qualifying session. Its window ends at the earlier of that session's absolute expiry and now + `email_verification_seconds` (v16 "Clearance-window stability"). No function shortens a session's stored absolute expiry, so a settings change cannot cut the window.
- **One pending attempt.** A newer Step A supersedes a pending attempt by closing it as `cancelled` (`clearance.cancelled`, actor the user). r5 has no "superseded" cause; `cancelled` is the nearest closed status, and the user started the new attempt.
- **Repeat notice.** `security.clearance_repeated` goes to active admin-equivalent users other than the target for every attempt after the first since the active set began. That is the earliest active restriction, which is "since their last clearance". There is no numeric threshold (v16).
- **Invalidation (U-15, DEFAULT):**
  - the qualifying session ends (sign-out, revocation, a disable, an admin's session revocation): `check_failed`, because Step B can no longer run from that session. This answers U-15 ("does a direct disable count?") with yes, through the session;
  - a further recovery: `recovery` (trigger on `recovery_restrictions` insert);
  - a credential change: `credential_changed` (trigger on `users.credential_epoch`);
  - `company_suspended` is written by unit D8 (KL-23).
  The actor is the bound user when there is one, otherwise the system.
- **Rotation.** `app_rotate_session` now creates the new session first, moves a pending attempt to it, and only then revokes the old one. The guard allows that one change: same user, an unrevoked replacement session with the same absolute expiry, nothing else changed. Otherwise rotation would end the attempt.
- **Lazy expiry.** `app.expire_clearance_attempts` runs under the company lock in Step A, `app_cancel_clearance_attempt`, containment filing and containment approval. As with KL-16, it rolls back when the calling function then refuses; readers ignore attempts past `expires_at` regardless.
- **Cancel.** `app_cancel_clearance_attempt()` (acube_app) cancels the bound user's pending attempt from any of their sessions: `done` with the attempt ID, or conflict `no_change`.
- **Audit and notifications** follow r5 D.3 #31 and #34–#36, D.8 keys, and E.2 #7–#8. The four `clearance.*` names written here are reserved as database-only.
- **Tests:** `db/tests/32_clearance_step_a.sql`; mutations M1–M16.

## IMP-025 — Unit D7f: recovery clearance Step B (v16 §11.17); DEFAULT unless stated

- **Only the qualifying session.** Every Step B function finds the pending attempt whose `session_id` is the bound session, under the company lock and after lazy expiry. Any other session, including another session of the same user, is refused with ACB04. As a second line behind the D7e triggers, a changed `credential_epoch` or active restriction set is also refused with ACB04.
- **Tokens.** `email_verification_tokens` stores a hash only, generated by `app.new_token()`, single use, with a lifetime of `email_verification_seconds`. A new request revokes the attempt's earlier live tokens. Without the parameter, requests fail with ACB02 (D21 pending; IMP-021). Every unusable token is refused with ACB04 without saying why: unknown, used, revoked, expired, another attempt or kind.
- **Outbox.** Kinds `email_confirmation` and `email_change_confirmation` (r5 E.3 #4–#5). The confirmation payload is the token, as for invitations. The change payload is JSON `{"token", "email"}`, because the mailer must send to the new address, which is not yet in `users`. This payload shape is a DEFAULT.
- **No recovery email change.** `app_request_email_confirmation` sends to the current address; `app_confirm_email` requires that address to be unchanged. The change functions are refused (ACB04).
- **After a recovery email change.** Confirming the current address is refused (ACB04). `app_request_email_change(new)` trims the address and refuses all of the following with one generic 22023, so a taken address is not disclosed:
  - an invalid address;
  - the current address, or an address any user holds (`users.email` is unique across companies);
  - an address a recovery set. Here that is the `change ->> 'email'` of the approved `change_email` requests behind the attempt's restrictions. The key is this decision's reading, because `change_email` itself is not yet available (KL-18, KL-24). *Amended by Z-05 (2026-12-20, 00108, KL-24): the address is kept on each `change_email` restriction row (`set_email`, required) and read there, so an immediate change with no request row counts too.*
  `app_confirm_email_change` checks the address again, sets it, writes `user.email_changed` with `request_id` null and no address (r5 D.8), then clears.
- **Clearance.** Every restriction in the attempt's set is cleared with `cleared_by_auth_event_id` = the qualifying authentication event. The attempt is completed, live tokens are revoked, `clearance.completed` records the cleared IDs, and `security.clearance_completed` goes to the target and the admins (r5 E.2 #9).
- **Reserved names:** `clearance.email_requested`, `clearance.completed`, `user.email_changed` (database-only).
- **Hardening (CX-D7f):** `complete_clearance` is all or nothing (every restriction cleared and exactly one attempt completed, else ACB04 and rollback); every address comparison uses `lower(btrim())` on both sides.
- **Tests:** `db/tests/33_clearance_step_b.sql`; mutations M1–M14. Untested defensive branches: the all-or-nothing check in `complete_clearance`; the credential and restriction-set re-check in `app.bound_clearance_attempt`, and the unchanged-address check in `app_confirm_email`. The D7e triggers close the attempt before either can be reached.

## IMP-026 — Unit D8a: company suspension and reactivation (v16 §11.17; contract suspendTenant, reactivateTenant); DEFAULT unless stated

- **Functions.** `platform_suspend_tenant(token, tenant_id, reason)` and `platform_reactivate_tenant(token, tenant_id, reason)`, `acube_platform` only.
  - They require a verified platform session (ACB04).
  - The reason is trimmed and must be 1–500 characters, as in the contract's `TenantStatusChange` (22023).
  - They take the company lock (`FOR NO KEY UPDATE`, the same mode as every other function, as v16 requires).
  - An unknown company gets ACB04. The API maps it to the contract's 404; for a platform admin this discloses nothing, because they can list every company.
- **Result.** Both return `app.action_outcome`. A company already in the requested state gets `conflict / no_change` (the contract's 409) and nothing is written. The API reads the company afterwards for the `Tenant` body. This mirrors the r5 F.3 typed results.
- **Suspension,** in one transaction (v16, owner decision 2026-12-07):
  - the company becomes `suspended`;
  - each `pending` clearance attempt is invalidated with cause `company_suspended`. The tenant row is `clearance.invalidated` with actor P, `actor_user_id` null and `details.platform_admin_id` (r5 D.3 #34, D.8). An attempt already past its window is recorded as `expired` instead, which is the truth;
  - every session of the company is revoked (contract: "revokes their sessions"). The attempts are closed first, so the session trigger finds nothing pending and writes no `check_failed`;
  - restrictions are never touched;
  - `platform.tenant_suspended` records `reason` (the contract: "Recorded in the platform audit log"), `invalidated_attempt_ids` and `outcome` `suspended`, with no tenant user (r5 platform log pairs). The key names are this decision's;
  - nobody is notified at suspension. r5 E.2 #10 sends the restart notice on reactivation.
- **Tokens.** A new trigger revokes the live Step B tokens of any attempt that leaves `pending`, for any reason. v16 requires this explicitly for suspension ("invalidates their email tokens"), and it holds generally.
- **Reactivation** restores nothing. `security.clearance_restart_required` goes to every target whose attempt this suspension invalidated and who is still restricted, and to the active admins (r5 E.2 #10). "This suspension's" attempts are found as `closed_at = suspended_at`: both are set in the suspending transaction. An attempt invalidated for any other reason does not count. `platform.tenant_reactivated` records `reason` and `outcome` `reactivated`. There is no tenant row: r5 pairs none with reactivation.
- **Racing clearance.** `start_clearance` now takes the company lock (re-entrant; `auth_complete_two_step` already holds it) and starts nothing unless the company is `active`. Step B needs a pending attempt, found under the lock, and suspension leaves none. Whichever transaction commits first wins (v16).
- **Tests:** `db/tests/34_company_suspension.sql`; mutations M1–M14. Untested defensive branch: the still-restricted condition in the reactivation recipients. Nothing but clearance clears a restriction, and clearance cannot run while the company is suspended.

## IMP-027 — Unit D8b: company suspension requests (v16 §11.17, owner decision 2026-12-07); DEFAULT unless stated

- **Owner decision.** v16 §11.17 fixes the following. They are implemented as written:
  - the table's columns;
  - the two reason codes and no free text;
  - the filing conditions and the single `has_eligible_containment_approver` predicate, which is shared with containment;
  - one open request per company, also enforced by a partial unique index;
  - the four statuses and their trigger-enforced transitions;
  - the re-check before actioning, with `no_longer_eligible`;
  - serialized decisions: company lock, then request lock, then the `open` re-check, with `already_decided`;
  - immutable rows;
  - target exclusion, notification of every active admin except the target, and generic errors.
- **Results.** Every function returns `app.action_outcome`:
  - filing gives `pending` with the request ID;
  - a decision on a request that is no longer open gives `conflict / already_decided` (the r5 conflict code) and writes nothing;
  - a re-check failure gives `conflict / no_longer_eligible`. The request is then dismissed and audited, and nothing is suspended.
- **Refusals.** Every filing or cancellation refusal is a generic ACB04: unknown target or request, unverified session, a requester who is not admin-equivalent, a requester outside the restricted set, an eligible approver existing, an open request, or a company that is not active. An unknown reason code gets 22023. On the platform side, an unverified session or an unknown request gets ACB04.
- **No tenant listing.** The contract has no tenant operation for these requests, and v16 forbids showing one to the target. `acube_app` therefore gets no privilege on `company_suspension_requests`. The D7d audit policy is extended so that the target never reads a `company_suspension.*` row about themselves. The rows stay permanently hidden, as in IMP-023. Filing notifies `notify_admins` excluding the target, which includes the requester.
- **Cancelling** is open to the requester or another restricted-set member, never the target. It does not need a verified session, because v16 requires one only for filing and approving. Nobody is notified: r5 E.2 has no notice for it.
- **Actioning** uses the D8a behaviour through the shared internal `app.suspend_company`. `platform.tenant_suspended` then carries `reason` `company suspension request` and the `request_id` instead of free text (DEFAULT key use). The tenant row `company_suspension.actioned` (actor P) is paired with `platform.suspension_request_actioned`. A system dismissal names no platform admin on the request or the tenant row (r5). The platform row still records the admin whose call found it.
- **Platform listing** shows request ID, company ID and name, reason code, time and status, never a user. It covers every status, paged by ID. The owner decision names the fields; the statuses shown are this decision's.
- **Reserved names:**
  - tenant: `company_suspension.requested`, `.cancelled`, `.actioned`, `.dismissed`;
  - platform: `platform.suspension_request_actioned` and `platform.suspension_request_dismissed`.
  All are database-only, because they are not in the contract.
- **Guard (CX-D8b-1):** besides immutability and the allowed transitions, a transition must stamp `decided_at = now()`, and a named platform admin must be active.
- **Tests:** `db/tests/35_suspension_requests.sql`; mutations M1–M23. Untested defensive branches:
  - the company-active check at filing (binding already refuses a suspended company);
  - the explicit never-the-target check at cancellation (a target is never in their own restricted set);
  - the target row lock.

## IMP-028 — Unit D9: E10 blocked; Stage D catalogue completed (D9a); INTERPRETATION and DEFAULT

- **E10 (r5 Part C) is not implemented: Blocked (INTERPRETATION of a frozen prerequisite).** r5 §C.2a says: "E10 must not be implemented until the `two-step` policy has approved values (P3), enforced before the database call with the shared counters required by A4." P3 is pending (KL-3, IMP-005), and rate-limit numbers are never invented. Without that bound, each locked attempt would commit a durable `platform.totp_enrolment_failed` row with no limit. The following therefore stay as they are in 00008:
  - the start function's boolean result;
  - the session binding and the lock checks;
  - the contract body;
  - `platform.totp_enrolment_failed`.
  The owner must first approve P3. KL-25.
- **Catalogue check (D9).** Every name in r5 D.3 (40), D.4 (5), E.2 (11) and E.3 (6) was compared with migration 00009 (`catalogue_check.py`, a local script).
  - **Missing before D9a:** `user.authenticator_reset`, `user.identity_unlinked`, `user.trusted_devices_revoked`, `user.protection_cleared` and `platform.totp_enrolment_failed`.
  - All E.2 notification types and E.3 outbox kinds were present. The D.2 moves were made in units D2, D3 and D5.
- **D9a (DEFAULT):**
  - `clear_protection` now writes `user.protection_cleared {request_id}` (r5 D.3 #20, D.8).
  - `contain_revoke_devices` writes `user.trusted_devices_revoked {request_id, revoked_count}` (#19). Before this, the D7d comment said the device names were application-only. That was wrong: the contract name is `auth.trusted_device_revoked`, a different event.
  - Both are reserved database-only names.
  - As for `user.enabled` after an approved reactivation, the actor is the request's requester. The approver is recorded by `account_action.approved`.
- **Not reserved yet:** `user.authenticator_reset` and `user.identity_unlinked` (#17, #18). Their actions have no approved permission code (KL-18), so no function writes them, and the audit-name check rightly rejects reserved names with no writer. No application role can write them meanwhile, because neither is an application name. They are reserved with their writers.
- **Tests:** tests 29 and 31 assert both events. Before the writers existed, each assertion failed (`got <NULL>`).

## IMP-029 — P06-E: the remaining Prompt 06 documents; DEFAULTS and owner-instruction records

**Sources.** The owner's Prompt 06 decisions D1 to D20 (2026-12-06), taken verbatim from the owner message "Prompt 06: Owner Decisions and Implementation Authorization", and the execution plan §10. Frozen sources (v16, r1–r5, the owner review package) are not edited.

**Delivered:**
- `docs/security/THREAT_MODEL.md`: statuses taken from the test evidence, and new sections on identity flows (ASVS 5.0 V6–V10), the API (OWASP API Top 10 2023), operations, and a verification summary.
- `docs/security/SECURITY_CONTROLS.md`: statuses, the ASVS 5.0 and API Top 10 maps, and sections for D6, D9, D10, D19, D22, D4, D5, D7, D14, D8, D11, D16, D17, D20, headers and CSP, D13 and D12.
- `docs/security/INCIDENT_RESPONSE.md` (D15).
- `.github/workflows/security.yml` (D16, D17).
- `.env.example` (D5).
- ADR-007 Amendment 1.
- Corrections to `docs/api/AUTHENTICATION.md`: DB-10 is now closed by 00008, platform two-step is in the contract, and reset revokes trusted devices.
- `SECURITY_FINDINGS.md` P06-E status section.
- Risk register: R-05, R-11 and R-14 updated; R-24 added.
- Decision register: the D1–D20 records.

**Defaults (Claude's, for the owner's review):**
1. **Environment variable names** in `.env.example` (`ACUBE_*`) are proposals that Prompt 07 may rename. Every value is a placeholder.
2. **Workflow design.**
   - Scanners run as digest-pinned containers with the repository mounted read-only, as D17 requires. Gitleaks runs with no network.
   - govulncheck runs through `go run` at a pinned version, because D17 allows existing Go tooling.
   - Semgrep uses the registry rulesets `p/javascript`, `p/typescript`, `p/react`, `p/golang`, `p/owasp-top-ten` and `p/secrets`, each confirmed to exist on 2026-12-09. It fails on ERROR severity and excludes `docs/reference`, `.claude` and the generated client.
   - OSV-Scanner fails on any advisory not excepted in `osv-scanner.toml`.
   - Versions were the latest releases on 2026-12-09: gitleaks v8.30.1, OSV-Scanner v2.7.1, Semgrep 1.188.0, govulncheck v1.10.0, checkout v7.0.1, setup-go v7.1.0. The SHAs and digests were resolved with `gh api` and `docker buildx imagetools inspect`.
3. **D8, D11 and D14 are proposals, not decisions.** The owner asked for proposals before enforcement, so the D8 file limits, the D11 export limits and the D14 event names are written as proposals, and nothing enforces them. The D7 values stay in the decisions package (P3, P4) and are not repeated.
4. **D4 format detail.** One data key per value, and additional authenticated data binding the company, table, column and row. This refines the approved D4 design for Prompt 07, which may adjust it with review.
5. **Incident severity levels** are proposals. The plan states no legal obligation or deadline (D15).
6. **Decision register.** The 2026-12-06 decisions are recorded under the same message's requirement 6. Approvals and instructions are kept apart, and no value is added that the owner did not approve.

**Test coverage gap found while writing SC-DEL-24 (DEFAULT: closed test-first).** No test covered second-admin requests during a suspension. Three assertions were added to test 27:
- a request filed before the suspension is fulfilled during it;
- a request filed after the suspension began is refused (`ACB04`);
- acceptance is refused while the company is suspended, and succeeds after reactivation.

The behaviour was already in the code, so the new assertions passed at once. Their strength was shown by mutation instead (`mut_p06e.py`), and all three mutants were detected:
- **S1**, never fulfil during a suspension: the test fails with `not permitted`;
- **S2**, fulfil any request during a suspension: the `ACB04` assertion fails;
- **S3**, acceptance ignores the company status: the refusal assertion fails.

**Not done:**
- The container scanners were not run locally, because Docker Desktop was not running. Starting it is a heavy change to the machine, and earlier runs here were killed for low memory, so it was not started (KL-26).
- The workflow has not run in CI, because nothing is pushed.

## IMP-030 — P17: provider contracts, CI adapters and documents; DEFAULTS

**Sources.** `prompts/17_PROVIDER_CONTRACTS_AND_ADAPTERS.md`; ADR-007, ADR-009, ADR-010 (accepted 2026-12-05); BR-AUTH-003; the owner's D8 and D16 instructions. No ADR is changed.

**Delivered (test-first; every package started red):**
- Go module `apps/api` (`github.com/hprabhash/acube-hrms/apps/api`, Go 1.27.4, standard library only), so no dependency was added (D20).
- `internal/providers/identity`: `Provider`, `NewSecret`, `PKCEChallenge`, `RedirectAllowlist`; suite `identitytest`; fake `identityfake`.
- `internal/providers/email`: `Sender`, `Message.Validate`, `DeliveryState` and `Advance`; suite `emailtest`; fake `emailfake`.
- `internal/providers/notify`: `Channel`, `Notification.Validate`; suite `notifytest`; memory in-app channel `notify/inapp`.
- `internal/providers/queue`: `JobQueue[Tx]` with `EnqueueTx` (ADR-009 transactional enqueue), `Job.Validate`, `Permanent`; suite `queuetest`; fake `queuefake` with transactions and claimed runs.
- `internal/providers/storage`: `Storage`, ADR-010 keys (`tenants/{company}/{purpose}/{file}`), `ParseKey`, `CheckCopy`, `ContentDisposition`; suite `storagetest`; filesystem adapter `storagelocal` with HMAC-SHA256 signed URLs and an HTTP handler (ADR-010's local adapter).
- `internal/providers/scan`: `Scanner`, `ReadExactly`; suite `scantest`; fake `scanfake` (EICAR only).
- Documents: `docs/architecture/` PROVIDER_CONTRACTS, AUTHENTICATION_AND_GOOGLE_LOGIN, EMAIL_PROVIDERS, NOTIFICATIONS, QUEUE_AND_WORKERS, OBJECT_STORAGE; `.project/provider-matrix.md`; a providers block in `.env.example` (placeholders only).

**DEFAULTS (Claude's, routine; the owner may change any):**
1. Module path `github.com/hprabhash/acube-hrms/apps/api`, after the Git user name. Prompt 07 may rename it.
2. Quarantine prefix `quarantine/` in front of the ADR-010 key, so unscanned files are separable by prefix (lifecycle and access rules).
3. Purpose is a free identifier (`[a-z][a-z0-9_]{0,31}`) chosen by the calling module; no list of purposes is invented.
4. No email attachments: documents are sent as links behind authorization.
5. Engineering timeouts proposed in PROVIDER_CONTRACTS (10 s provider call, 30 s scan) and the fake's backoff (1, 2, 4 … minutes, capped at one hour) are engineering defaults, not business rules, and are not enforced anywhere yet.
6. Email delivery transitions allow `delivered` and `bounced` straight from `queued`, because a provider event can overtake the send call.
7. No per-company provider configuration (the brief's default).

**Not done, and why (KL-28):** the Google OIDC, SES, Resend, S3 and River adapters, and a ClamAV-type scanner. They need vendor SDKs (new dependencies), sandbox accounts or the hosting decision (BR-INFRA-001), and the brief requires each to pass its suite before use. Live Google credentials are optional for CI. The configuration loader that refuses fakes in production belongs to Prompt 07.

**Equivalent mutants (no behaviour distinguishes them):** B05 (the size check in `storagelocal.write` is implied by the SHA-256 check), B10 (a wrong HTTP method still fails the signature or `Content-Type` check), B18 (the in-app memory map is idempotent by key).

**Environment note:** `go test -race` needs cgo, and no C compiler is installed, so the race detector did not run. A deterministic concurrency test covers the queue fake's claim instead.

## IMP-031 — P10/18: test infrastructure; DEFAULTS

**Sources.** `prompts/10`, `prompts/18`; `docs/testing/TEST_STRATEGY.md` (approved baseline 2026-12-05); ARCHITECTURE_BASELINE (Vitest 5.1.2, Playwright 1.65.2; native PostgreSQL 19 for Go integration, owner decision 2026-12-05); ADR-004 (pgx); AGENTS.md (Turborepo docs read: `guides/tools/vitest.mdx`).

**Delivered (test-first where the code is new; characterization plus mutation where it already existed):**
- `apps/api/internal/testdb`: a guard that mirrors `db/scripts/test-db-guard.sh`, and a harness that gives each test a fresh copy of `acube_test_go_template`, re-applies the database privileges a template copy loses, gives pools per role that check `current_user` on every connection, and drops the copy afterwards. `db/scripts/go-test-template.sh` builds the template.
- Vitest in `packages/api-client` (13 tests: CSRF on POST, PATCH and DELETE only; empty and missing token; token read per request; same-origin credentials; `isProblem`) and `apps/web` (harness tests: keyboard interaction, accessible queries, the axe helper on a clean and a broken form).
- Playwright in `apps/web`: production build, 6 projects (3 viewports × light and dark), axe for WCAG A and AA, console errors, sideways scroll, and elements past the viewport edge.
- `turbo.json` `test` task (per-package, with `transit`, as the installed docs recommend); root `pnpm test`; `scripts/quality.sh fast|pr`.
- `docs/testing/TEST_DATA.md`; TEST_STRATEGY "Current state", browser conventions and journey coverage; `.project/QUALITY_DASHBOARD.md`.

**DEFAULTS (Claude's, routine; the owner may change any):**
1. Go integration tests sit behind the build tag `integration`. A missing template fails with instructions; it is never a skip.
2. Go tests own the `acube_test_go_` prefix, separate from `test.sh`'s `acube_test` and `acube_test_run`, so neither runner can drop the other's databases.
3. Sessions log in as the local superuser and run as the role (`options=-c role=`), exactly as the SQL suite does. The runtime roles have no local passwords (roles.sql), so this is the only way without changing the bootstrap. `current_user` is checked on every new connection. The residual risk is recorded as KL-30.
4. The template holds the fixtures, so integration tests start from the same synthetic companies as the SQL suite. `quality.sh pr` always rebuilds it.
5. axe-core is called directly through a 10-line helper instead of adding `jest-axe` or `vitest-axe`, and `@testing-library/jest-dom` is not added: fewer dependencies (D20).
6. Colour contrast is checked only in the browser, because jsdom has no layout.
7. Playwright runs against a production build with 0 retries. The overflow check is element-based, because the starter CSS sets `overflow-x: hidden` on `body`, which clips content without scrolling (found by mutation, see the test evidence).
8. The starter UI components are not tested: P08 replaces them. The web harness tests prove the tooling instead.
9. The 15 Prompt 18 journeys are added with the slices that make them possible. Those of blocked slices stay blocked (IMP-007); `.project/QUALITY_DASHBOARD.md` tracks them.

**New dependencies (documented reason):** pgx v5.11.0 (ADR-004; with puddle, pgpassfile, pgservicefile, x/sync, x/text); Vitest, @vitejs/plugin-react, jsdom, Testing Library (react, dom, user-event), axe-core, Playwright, @axe-core/playwright, all named by the test strategy and the architecture baseline.

**Not done, and why:** CI wiring is P12. Both database guards accept only the Windows data directory, so CI on Linux needs an adapted guard (KL-31). The race detector still needs cgo (KL-29).

## IMP-032 — P12: CI on GitHub Actions; DEFAULTS

**Sources.** `prompts/12`; `prompts/10` and `18` (pull-request checks); SECURITY_CONTROLS §12 (D16, D17); owner decision 2026-12-05 (native PostgreSQL, no Docker); repository branch conventions (`master` production, `develop` integration).

**Delivered:** `.github/workflows/ci.yml` (jobs `changes`, `web`, `go` with the race detector, `database`, `contract`, `e2e`, `gate`); a runner rule in both database guards, tested (`guard_test.go`, `db/scripts/test-db-guard-selftest.sh`); `scripts/quality.sh` gains the guard self-test and the sqlc step; `E2E_SKIP_BUILD` in the Playwright config; `docs/development/CI_CD.md`, with the flow, required-check recommendations and the workflow security review.

**DEFAULTS (Claude's, routine; the owner may change any):**
1. The database job installs PostgreSQL 19 natively from PGDG rather than using a service container. A container reports a non-loopback server address, so it would need the guard weakened; native install keeps every guard check and matches the owner's no-Docker decision.
2. Runner rule for both guards (narrowed after CX-P12-1): with no `LOCALAPPDATA`, the expected directory is the constant `/home/runner/work/_temp/acube-hrms/pgdata19`, and only when `GITHUB_ACTIONS` is exactly `true`, `RUNNER_ENVIRONMENT` exactly `github-hosted` and `RUNNER_TEMP` exactly `/home/runner/work/_temp`. No variable chooses the path, and `ACUBE_PG_DATA` is still ignored. A self-hosted runner is refused; one would need its own reviewed rule.
3. Path awareness through a `git diff` job instead of a third-party filter action (fewer dependencies). The single `CI gate` job is the recommended required check, because a skipped job counts as passed.
4. Change areas: Go also runs on database changes, and the database job also on Go changes (the Go integration tests read the migrations). Workflows, lockfile, workspace manifest, `.npmrc`, root package and turbo files, `scripts/` and the shared TypeScript and ESLint configs run everything (CX-P12-2). A docs-only pull request runs no quality job; `security.yml` still runs.
5. Node 26 (the active LTS, matching this machine); Go from `go.mod`; pnpm from `packageManager`.
6. SBOM, provenance, image scanning and deployment environments are Prompt 13.

**Not verified:** neither workflow has run on GitHub (nothing pushed, KL-33). actionlint was not run: this session's permission settings refused it. The workflows were parsed with js-yaml and checked by script for SHA pinning, permissions, `persist-credentials` and the gate's dependencies. The `changes` logic was exercised locally with six file lists. Branch protection could not be read: the GitHub CLI is signed in to another account, and the API answers 404.

## IMP-033 — P07-F unit F2: the tenant data-access layer; DEFAULTS

**Sources.** TENANT_CONTEXT_DESIGN §2 (G3–G5), §7 (request lifecycle); ROADMAP §4 item 1; ADR-004; MODULE_BOUNDARIES §1–2.

**Delivered (test-first):**
- `internal/platform/db`: `Tenant.Do(ctx, token, Read|Write, fn)` opens a read-write transaction and runs `app.bind_session($1)` as its first statement, with the raw cookie bound as a parameter. It then runs `fn` with a narrow `Tx` (Exec, Query, QueryRow: sqlc's DBTX, so no commit, rollback or connection access).
  - `Read` always rolls back; `Write` commits on success.
  - An error or panic rolls back; the panic propagates.
  - Malformed tokens are refused without a database call.
  - `ErrNoSession` covers every unbound case.
- `Configure(pool)`: describe-exec mode with no statement or description cache; `DISCARD ALL` in `PrepareConn` before each hand-out; a connection released inside a transaction is destroyed.
- `internal/archtest`: only `internal/platform/db`, `internal/testdb` and `cmd/` may import `pgxpool` or `pgx/stdlib`, and only `internal/platform/db` may contain `bind_session` outside tests. A vacuity guard checks that the walk sees the tree.
- `internal/testdb`: fixture constants; every copy refreshes the two fixture sessions' expiries; `PoolConfig` for callers that add their own hooks.

**DEFAULTS:**
1. `MODULE_BOUNDARIES.md` describes `internal/platform/tenancy` as a helper "that sets `app.tenant_id`". That predates 00008, where the binding comes only from `app.bind_session`. The binding lives in `internal/platform/db` and `Binding` is its result; no code sets `app.tenant_id`. **INTERPRETATION** of a superseded line; MODULE_BOUNDARIES itself is not edited here.
2. `DISCARD ALL` runs on acquire rather than on release, because pgx's `AfterRelease` cannot run queries. That costs one round trip per request, accepted for G4. Describe-exec mode avoids a statement cache that `DISCARD ALL` would invalidate. Mutant D8 (cache on) fails the tests, which confirms the coupling.
3. The binding is read as text UUIDs and timestamps. Typed IDs come with the shared `ids` package when a slice needs them.

**Tests:** 9 integration tests, 1 unit test, 3 architecture tests; mutants D1–D9 all detected; an architecture probe (pgxpool import plus `bind_session` in a module) fails both rules.

**Untested by design:** `AfterRelease`'s destroy path. `Do` always ends its transaction, so no connection reaches it in a transaction; it is defence in depth.

## IMP-034 — P07-F units F1 and F3: configuration and HTTP foundation; DEFAULTS

**Sources.** `prompts/07` (validated config; slog; bounded timeouts; no secret or PII leakage); docs/api/ERRORS.md and README §2; SECURITY_CONTROLS §7 and §13; `.env.example`; IMP-030 (the loader must refuse fakes in production).

**Delivered (test-first):**
- `internal/platform/config`: `Load(lookup)`, which reports every problem at once and never echoes a value. It checks:
  - environment `development`, `test` or `production`;
  - listen address;
  - one database URL per runtime role, and the URL must name that role (never the owner or a superuser);
  - assertion key ID, and a key of at least 32 bytes;
  - public origin (a bare origin);
  - trusted proxy CIDRs;
  - email and storage providers from known lists, with the local storage root and signing key.
  - **Production refuses** fake or local adapters, plain HTTP origins, and database URLs without `sslmode=verify-full`.
  - `Secret` and `SecretBytes` print, marshal and log as `[REDACTED]`.
- `internal/platform/httpx`:
  - `RequestID`: a server-generated ULID; any client-sent value is ignored.
  - `Problem` and the named problems; `WriteProblem` adds `requestId`, the path without its query as `instance`, and `no-store`. 401, 403 and 404 never carry a `detail`.
  - `Recover`: a generic 500; the panic goes to the log with the request ID; `http.ErrAbortHandler` propagates.
  - `APIHeaders`: no-store, nosniff, referrer policy, COOP, CORP, a deny-all CSP for JSON, and never a CORS header.
  - `AccessLog`: method, path without query, status, size, duration and request ID only.
  - `DecodeJSON`: `application/json` only, 1 MiB cap, unknown fields refused, one value only.

**DEFAULTS:**
1. The API's CSP is `default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`, because API responses are JSON. The page CSP in SECURITY_CONTROLS §13 belongs to Next.js (Prompt 08). `Cross-Origin-Resource-Policy: same-origin` is added for the same reason.
2. New problem codes `payload_too_large` (413) and `unsupported_media_type` (415), added to ERRORS.md. A new code is a compatible change (VERSIONING.md); they are served under every operation's default problem response.
3. `MaxBodyBytes` is 1 MiB for JSON. This is an engineering default for well-formed JSON bodies, not a business limit; upload limits wait for D8 (KL-27).
4. Unknown JSON fields are refused, so a client cannot add fields such as a company ID. The contract's schemas define the accepted fields.
5. Request IDs are ULIDs, as in the contract's examples.
6. Field encryption, mailer and Google settings join the loader with their units. They are not required before the code that uses them exists.

**Tests:** config 6 tests, httpx 9 tests. Mutants: config C1–C9 and the secret-leak family C6–C6g (C6c, C6f and C6g first survived; the test now checks raw bytes and requires the `[REDACTED]` marker); httpx H1–H13. All are detected.

## IMP-035 — P07-F unit F4: session cookies, the Origin check and CSRF; DEFAULTS

**Sources.** ADR-007 (`__Host-` cookie, Secure, HttpOnly, SameSite=Lax; an Origin check on every unsafe method; a per-session CSRF token); docs/api/AUTHENTICATION.md §1 (three cookies; platform and tenant cookies never cross; `X-CSRF-Token` holds the `csrfToken` from `GET /auth/session`; public sign-in relies on the Origin check).

**Delivered (test-first)** in `internal/platform/session`:
- Zones `Tenant`, `Platform` and `TwoStep`. Each reads only its own `__Host-` cookie, so a cookie without the prefix is ignored.
- `Set` writes a browser-session cookie, or a cookie with a max-age for "keep me signed in". `Clear` expires the cookie.
- `RequireOrigin`: every unsafe method needs exactly one `Origin` header, equal to the configured public origin. A missing header, `null`, a scheme downgrade, a suffix trick, another port or two headers all get 403.
- `RequireCSRF`: an unsafe method needs exactly one `X-CSRF-Token` header that matches the session (constant-time compare). Without a session cookie the answer is 401 `unauthenticated`.

**DEFAULTS:**
1. The CSRF token is HMAC-SHA256 with a dedicated key (`ACUBE_CSRF_KEY_HEX`, which must differ from the assertion key) over SHA-256 of the session token. It needs no storage, changes whenever the session rotates (ADR-007 rotation points), can be checked before any database work, and does not reveal the session token.
2. A missing `Origin` header on an unsafe request is refused. Browsers send it, and server-side callers (Next.js) must set it.
3. Safe methods (GET, HEAD, OPTIONS, TRACE) are not checked; they must never change data (a contract rule).

**Tests:** session 6 tests. Mutants S1–S10 (S6 redone as a compiling prefix-match mutant): all detected. CSRF-key config: 3 new cases.

## IMP-036 — P07-F unit F5: HTTP server, health endpoints and the entry point; DEFAULTS

**Sources.** `prompts/07` (bounded timeouts, graceful shutdown, health); ADR-002 (Chi v5.5.0; route groups per security zone); ADR-007 (Next.js forwards only `/api/*`); SECURITY_CONTROLS §11 and §13.

**Delivered (test-first):**
- `internal/platform/server`:
  - `Handler` chains the middleware in this order: request ID, access log, recover, headers. Unknown routes and wrong methods return a 404 problem. `/api/v1` sits behind `RequireOrigin`.
  - `/healthz/live` and `/healthz/ready`. Readiness runs with a deadline; on failure it returns 503 `unavailable` without naming the cause, and the log records only an error class.
  - `New` returns a server with bounded timeouts, and net/http errors go to slog. `Run` shuts down gracefully, with a grace period.
- `cmd/api`: validates the config before any network work, opens one pool per runtime role with `db.Configure`, serves, and stops on SIGINT or SIGTERM.
- Dependency `github.com/go-chi/chi/v5 v5.5.0`, the version ADR-002 approved, added offline from the module cache.

**DEFAULTS:**
1. Health endpoints are `/healthz/live` and `/healthz/ready`, outside `/api/v1` and outside the contract. Next.js forwards only `/api/*`, so they are reachable only on the private network.
2. Timeouts: read-header 5 s, read 15 s, write 30 s, idle 60 s, header bytes 64 KiB, readiness 2 s, shutdown grace 20 s. These are engineering defaults; the hosting decision may tune them (BR-INFRA-001).
3. A wrong method returns 404 `not_found`; the contract defines no 405.
4. New problem code `unavailable` (503), added to ERRORS.md.
5. The default listen address is `127.0.0.1:8080`: the API is never exposed publicly (ADR-007).

**Tests:** server 10 tests (3 runs, stable), cmd 1 test. Mutants V1–V9 are detected (V2 and V7 redone as compiling mutants). V10 survived because Chi sub-routers inherit the NotFound handler; the redundant code was removed. Local smoke run of the binary: live 200, ready 503 (the local runtime roles have no passwords, KL-30), problem format and headers correct, no key in the log.

## IMP-037 — P07-F unit F6: the identity package's assertion signer and its boundary; DEFAULT and INTERPRETATION

**Sources.** TENANT_CONTEXT_DESIGN §9.1–9.4; ROADMAP §4 item 2 ("Only the identity package signs assertions. A Go test and a static analyser enforce the boundary. Go and SQL share the assertion and digest test vectors"); migration 00008 (`app.verify_assertion`, `app.google_ctx`); db/tests/08_assertions.sql vectors.

**Delivered (test-first)** in `internal/identity`:
- `principal` (unexported), made only by `newPrincipal`, which checks:
  - the purpose and `amr` pairs;
  - `cv`: digits (1–18) where it is required, exactly `-` elsewhere;
  - the closed `ctx` formats for each purpose and `amr`, including `<ctx>:<step>` for TOTP;
  - a lowercase UUID subject.
  The formats are a strict subset of what `app.verify_assertion` accepts.
- `sign` (unexported): a fresh v4 UUID `aid` from `crypto/rand` (fails closed when no randomness is available), `iat` and `exp`, and the HMAC-SHA-256 over the §9.2 message. The audience is fixed.
- `New(kid, key, lifetime)`: refuses a `kid` outside the SQL pattern, a key under 32 bytes, or a lifetime under one second; it copies the key. `GoogleCtx(issuer, subject)` counts lengths in bytes, like SQL `octet_length`.

**Boundary (static analyser):** `internal/archtest` `TestOnlyTheIdentityPackageSignsAssertions` fails if:
1. identity exports a `Sign*`, `*principal*` or `*mac*` identifier;
2. any other package contains the MAC prefix literal;
3. any package other than config and cmd reads `AssertionKey`.
It has a vacuity check. The compiler adds the rest: `principal` and `sign` are unexported.

**Shared vectors:**
- The SQL MAC vector (`ddacef…bbd9`) and the `link_google` context vector (`03714c…e4f8`) match in Go.
- Two new non-ASCII context vectors were computed independently in Python and with `app.google_ctx` on PostgreSQL 19, and pinned in Go.
- Integration test `TestTheDatabaseAcceptsWhatGoSigns`, on a throwaway database copy with a synthetic key and parameter: the database accepts a Go-signed assertion once, refuses a replay, a tampered MAC, another purpose and another subject, parses the TOTP step, and accepts a Go `link_google` context. It refuses a lifetime above `assertion_max_seconds`.
- Digest vectors (`app.account_digest`, 11.16 E) are shared when the account-action slice builds the Go side.

**DEFAULT:** the signer takes its lifetime as a required argument with no built-in value. `assertion_max_seconds` is an undecided owner value (D21 P2, "60 proposed"), and the database refuses every assertion while it is unset, so **sign-in cannot work in any environment until the owner approves D21 P2**. Tests use synthetic values only (G10).

**INTERPRETATION:** "a static analyser" is met by the AST-based architecture test, which runs with `go test` and in CI, rather than a separate `go vet` analyser binary. It checks the same properties without adding a dependency (`golang.org/x/tools`).

**Tests:** 8 unit tests and 1 integration test. Mutants I1–I13: all detected after two test strengthenings (I8: a vector with a non-ASCII issuer; I11: the service keeps its own copy of the key). I12 and I13 were redone as compiling mutants. An integration mutant (a Go audience change) is detected.

## IMP-038 — P07-F unit F7: the rate-limit mechanism (D7 A4, A5); DEFAULTS

**Sources.**
- SECURITY_CONTROLS §8: seven policies; 429 with `Retry-After` and the contract's RateLimit headers; "No limit is enforced until the owner approves its values".
- PROMPT06_DECISION_STATUS A4 (shared counters, none per process) and A5 (Prompt 07 defines trusted-proxy handling; client headers are never trusted blindly). P3 and P4: no values are approved.
- ROADMAP §4 item 9; contract `common.yaml` `RateLimit` and `RateLimit-Policy` headers.

**Delivered (test-first):**
- Migration **00010** `app.rate_limit_counters`:
  - 32-byte HMAC keys; no personal data.
  - `app.rate_limit_hit(key, window_seconds)`: a one-statement atomic fixed-window upsert; checks the key length and a 1–86,400 s window; EXECUTE for `acube_auth` only.
  - `app.rate_limit_purge(limit)`: owner-only, for the Prompt 09 job.
  - Down section with the local-teardown guard; added to the guard loop in `db/scripts/test.sh`.
  - DB test `36_rate_limit.sql`. The catalogue grant list and fingerprint in `10_platform_catalog.sql` were updated. The fingerprint was verified: without the two new functions it equals the previous value `223 c04d71b371a3e8534674f50fd7c01bde`.
- Query `RateLimitHit` in db/queries/identity.sql: checked by the tenant filter and type-checked by sqlc.
- `internal/platform/db.RateLimitCounter` on the `acube_auth` pool. A test keeps its SQL identical to the query file until sqlc generates it.
- `internal/platform/ratelimit`:
  - `ClientAddr(remote, xff, trusted)`; see DEFAULT 1.
  - `Limiter.Check`: HMAC counter keys, length-prefixed, policy-separated; fails closed when the counter fails.
  - `SetHeaders` and `WriteRefusal`: 429 `rate_limited`, `Retry-After`, `RateLimit: "<policy>";r=<remaining>;t=<seconds>` and `RateLimit-Policy: "<policy>";q=<limit>;w=<window>`.
  - The seven policies are defined with **Limit 0**, and a policy with Limit 0 never touches the counters.
- Config `ACUBE_RATE_LIMIT_KEY_HEX`, which must differ from the assertion and CSRF keys.

**DEFAULTS:**
1. Trusted-proxy handling (A5):
   - Only `X-Forwarded-For` is read, and only when the TCP peer is inside `ACUBE_TRUSTED_PROXY_CIDRS`. `Forwarded` and `X-Real-IP` are never read.
   - The chain is walked from the right, skipping trusted hops; the first untrusted address is the client.
   - An unparsable or empty entry stops the walk at the last trusted hop.
   - IPv4-mapped addresses are unmapped. An empty CIDR list means headers are never trusted.
2. The counter is PostgreSQL. The approved stack already has it, it is shared by every API server, and the hosting decision is open (BR-INFRA-001). Fixed windows are used for simplicity; the window algorithm can change behind `Counter`.
3. Failing closed: if the counter is unreachable, the request is refused (the caller logs the error). Sign-in cannot work without the database anyway.
4. The counter role is `acube_auth`. It is never bound, so anonymous sign-in can be counted before any session exists, and it holds no table privileges.
5. The header syntax follows the IETF RateLimit structured-field form that the contract's descriptions name.

**Not enforced:** no handler applies a limit. Each slice calls `Limiter.Check` with its policy, which passes until the owner approves values (D7 P3, P4) and configuration carries them. Purging finished windows is a Prompt 09 job.

**Tests:**
- DB test 36 (14 assertions); SQL mutants R1 (no window reset) and R2 (no key-length check) are detected.
- ratelimit: 8 tests, mutants L1–L13 all detected.
- Integration (`TestSharedCountersAcrossServers`): two pools count one row; no key contains the identifier. `TestOnlyTheAuthRoleCanCount`.
- SQL-sync test; config: 3 new cases.

## IMP-039 — P07-F unit F8: the request-validation boundary (r5 §C.2a); DEFAULTS and INTERPRETATION

**Sources.** r5 §C.2a "[r4] Validation-boundary requirements", rows 1–10 ("This proposal selects no library or framework. Whatever Prompt 07 uses must show this observable behaviour"); docs/api/ERRORS.md; ADR-006 (the contract is the source).

**Delivered (test-first):**
- `httpx.DecodeJSON(w, r, schema, v)`, the one body boundary. A schema is required: it panics without one.
  - Order: media type (415), then 1 MiB (413), then a token scan that refuses invalid JSON, trailing data, **duplicate member names at any depth (compared after unescaping)** and nesting over 64 (400), then contract-schema validation of the parsed value with numbers kept exact (422), and only then filling `v`.
  - A mismatch between the contract and the handler's Go type is a 500, never a silent pass.
- `internal/contract`: embeds the bundled contract (`openapi.json`, generated by `openapi/scripts/bundle.sh`; `check.sh` fails if stale) and compiles every operation's JSON body schema with **`github.com/santhosh-tekuri/jsonschema/v6` v6.0.3** (JSON Schema 2020-12, the dialect of OpenAPI 3.1; formats asserted).
  - Field errors carry an RFC 6901 pointer, a code from a fixed list and a fixed message; values are never echoed.
  - `cmd/api` loads the contract before listening.
- Contract rule `closed-request-bodies` in `check-contract.mjs`, with a self-test: every object reachable from a request body declares `additionalProperties: false`. The one open object, `Money`, was closed. oasdiff reports no breaking change against `develop`.

**DEFAULTS:**
1. Duplicates, syntax errors, trailing data and excessive nesting are 400 `malformed_request`; everything the schema rejects is 422 `validation_failed`. r5 row 8 asked Prompt 07 to choose and record this, applied to every operation; it is in ERRORS.md.
2. Library: santhosh-tekuri/jsonschema v6.0.3 (Apache-2.0), chosen because it implements JSON Schema 2020-12 fully. It was already in the module cache, so it was added offline. kin-openapi was not chosen because its OpenAPI 3.1 support is partial.
3. Formats such as `date` are asserted, not just annotated, because the contract uses them as constraints.
4. Field-error codes: `required`, `unknown_property`, `type`, `pattern`, `format`, `too_long`, `too_short`, `not_allowed`, `out_of_range`, `too_few`, `too_many`, `duplicate_items`, `invalid`. They are listed in ERRORS.md.

**INTERPRETATION of r5 row 9 ("one canonical parse"):** validation and the handler's value both come from `encoding/json`, over the same bytes. Duplicates are refused first, and they are the only way the same parser could produce two different values from one document, so the validated value and the handler's value are equal. The handler never sees the raw body.

**Coverage:** rows 1–10 are tested on real contract schemas (`TotpConfirmRequest`; `AssignmentRateCreate` for nesting and formats). E10's own operation (`enrolmentCode`) is not in the contract yet: E10 is blocked on D7 (KL-25), and it will use this boundary unchanged.

**Tests:** httpx decode tests (21 table cases, plus validate-before-decode, type mismatch and schema required) and contract tests (5). Mutants: B1b, B2 and B4–B7, and K1–K4 and K6 are detected. B3 and K5 survived because their code was dead (a redundant trailing check; a `$ref` request-body branch no operation uses); both were removed. K2 and K3 were redone as compiling mutants with Git Bash path conversion turned off.

## IMP-040 — P07-F unit F9: generated strict-server types and the body path; DEFAULTS

**Sources.** ADR-006 (oapi-codegen v2.9.0, strict server, Chi; the contract is the source); r5 §C.2a rows 9 and 10; docs/api/ERRORS.md (428 for a missing `If-Match`; a field error's pointer may be a parameter name).

**Delivered (test-first):**
- `internal/api/api.gen.go`, generated by oapi-codegen v2.9.0 from the embedded contract (models, strict-server interface, Chi wiring).
- `internal/api/stub.gen.go`: `Unserved`, written by `internal/api/internal/genstub`, with all 99 operations returning `ErrNotImplemented`, which is served as **404**. Modules embed it and implement operations one at a time.
- `go generate ./internal/api/` regenerates both files. `openapi/scripts/check-go-codegen.sh` now regenerates into a temporary directory and fails if either committed file differs, then builds `apps/api` and checks that the operation count equals the contract's.
- `api.Routes(impl, contract, log)` mounts every operation on the `/api/v1` router. Within an operation:
  1. Chi routing;
  2. parameters: failures are 422 field errors with the parameter name as the pointer, and a missing `If-Match` is 428 `if_match_required`;
  3. `contract.BodyMiddleware`: the F8 boundary, keyed by method and Chi route pattern;
  4. the strict handler.
  A handler error is a generic 500, and the log records only the error type. A binding failure after validation is a 500, because it means the contract and the type disagree.
- **One parse (r5 row 9):** the middleware gives the generated decoder a body that carries the validated value. oapi-codegen runtime v1.9.1 `BindJSONBody` binds from `ValidatedValue()`, matching names exactly, and never re-reads the bytes. The bytes are replayed only for its fallback path.
- Dependency `github.com/oapi-codegen/runtime v1.9.1` (ADR-006 runtime), added offline through a local file `GOPROXY`.

**DEFAULTS:**
1. An unimplemented operation answers 404, the same as a route that does not exist. ERRORS.md has no 501.
2. Parameter-error codes: `format`, `required`, `too_many`, `invalid`.
3. `cmd/api` does not mount `api.Routes` yet; the first slice mounts it with its implementation.

**Tests:** 7 API wiring tests (valid body bound exactly; 8 invalid bodies that never reach the handler, including a case-variant member name; a bad path parameter; 428; unserved 404; a handler error neither leaked nor logged as text) and the contract validated-value test. Mutants W1–W4 and M1–M4 are all detected (M3 redone as a compiling mutant).

**Found on the way:** oapi-codegen honours the config's `output` over `-o`. The first freshness-check run therefore wrote a stray `apps/api/api.gen.go`, and, because of the MSYS temp path, a directory under `C:	mp`. Both were inspected and removed. The check now writes a temporary config whose output path is converted to a native path.

## IMP-041 — Owner approval of recommended defaults applied (2026-12-10); OWNER, with DEFAULTS for the mechanism

**OWNER (2026-12-10):** "i approve with all the recommended defaults." **INTERPRETATION:** this covers each pending item with a written recommended value: A6 `assertion_max_seconds` = 60; A7 `second_admin_invitation_seconds` = 259,200; A8 the D7 P3 limits (decisions package §3.3); A9 the 2027-03-06 expiry. Items with no recommendation stay pending: the other D21 lifetimes, D7 P4, R-DEL-1 to 4, and R-DB10-1, which the owner directed stays unaccepted. The approval does not authorise commits, pushes or merges; those still need explicit instruction (IMP-008, KL-33).

**Delivered (test-first):**
- **Migration 00011:** `app.rate_limit_peek(bytea)`, a definer function, read-only, EXECUTE for acube_auth only, with a guarded Down. DB test 37; catalogue grant list and fingerprint updated (226 functions).
- **`ratelimit`:**
  - `Policy` gains `Rule` and `Counting`;
  - the eight approved rules are defined, the four P4 policies stay at Limit 0;
  - `Check` handles every-request rules; `Blocked` reads a failure-only rule before any work, and `Fail` counts a failure;
  - using a rule in the wrong mode is refused without touching the counters;
  - every counter failure fails closed;
  - the counter key includes the rule.
- **`db.RateLimitCounter.Peek`:** the `RateLimitPeek` query; a compile-time interface assertion; a SQL-sync test; a cross-server integration test.
- **Contract:** the three identity policies now have `status: approved` and a `decision` reference; numbers stay out of the contract. The `rate-limits` rule now accepts an approved status only with a D7 decision and date. The self-test asserts both new messages (fixture policy `draft`). No breaking change against `develop`.
- **`db/security/install-approved-parameters.sql`:** owner-run and idempotent. It installs the 10 approved parameters (A1, A3, A6 and A7) with their dates and references. It never overwrites a different stored value: it refuses and changes nothing, and the message names the key but not the value. DB test 38 covers this.

**DEFAULTS:**
1. Failure-only rules refuse when the failures in the window reach the limit: the next attempt after the 30th failure is refused.
2. A blocked check reports `Retry-After` until the window resets.
3. The install script is not run automatically by migrations. G10 says values are installed by an owner step in each environment.

**Tests:** limiter (5 new tests); mutants R1–R10 all detected (R9 redone as a compiling mutant). Contract mutants C1 and C2 detected (C1 redone after an invalid first mutant). Install-script mutants P1–P4 detected.

## IMP-042 — P08-F unit W1: design-system wiring and the application shell; DEFAULTS and INTERPRETATIONS

**Sources.** Frontend standard (approved 2026-12-05); candidate r1 design (navigation-flows §1–5, component spec §22–23, design-implementation-guide §1 and §3, breakpoints, responsive behaviour); Session schema (`permissions` "for menus only"); `x-acube-reserved-modules`.

**Delivered (test-first where logic):**
- **Dependencies (exact versions):** tailwindcss and @tailwindcss/postcss 4.3.5, next-themes 0.4.6, lucide-react 1.89.0, radix-ui 1.8.4, class-variance-authority 0.7.1, clsx 2.1.1, tailwind-merge 3.7.3; the web app also depends on `@acube/api-client`.
- **shadcn/ui:** `components.json` was written by hand, so no colour theme was applied. `shadcn add` then generated sidebar, sheet, tooltip, button, separator, dropdown-menu, avatar, skeleton and input. The CLI also did three things that were reverted:
  - it injected an off-brand `hsl()` sidebar palette into `globals.css` (removed);
  - it rewrote the `@/lib/utils` import to point at an unrelated npm package named `cn`, which it installed (removed);
  - it did not create `lib/utils.ts` (now written: the standard clsx and tailwind-merge helper).
- **Tokens:** `app/tokens.css` is a byte-for-byte copy of the approved candidate r1 `variables.css`. A test compares the bytes, and another fails if the global stylesheet contains a colour literal. It is excluded from Prettier, and that test caught one accidental reformat.
- **Theme and type:** `globals.css` maps Tailwind utilities onto the tokens only, with the approved radii and breakpoints. Inter comes through `next/font`. Body type is 13/20, with a `num` tabular-numerals utility, focus-visible rings, and a reduced-motion rule. next-themes uses the class attribute with the system default.
- **Menu:** `features/shell/navigation.ts` builds the menu from the union of permission codes: sections in the specified order, empty sections dropped, an item only in its first section, unknown codes ignored. It lists only items whose module is approved and whose permission codes are in the contract catalogue. Tests check that every listed code exists in the contract and that every icon is unique.
- **Session:** `features/session/read-session.ts` forwards only the `__Host-acube_session` cookie to `GET /api/v1/auth/session`, uncached. Cookie values are restricted to URL-safe characters. A 401 means signed out. Any other answer throws without echoing the cookie.
- **Shell:** the `(app)` layout gates every page on the session (no session redirects to `/sign-in`). It renders:
  - a floating sidebar: 256px visible, 64px collapsed, a remembered collapse state, the spec §22 item states (with a `<nav aria-label="Main">` landmark), and a footer account menu with My profile and the theme;
  - a 56px translucent header;
  - the floating content panel;
  - a left sheet below 900px.
- **Pages:** a minimal dashboard. `/sign-in` states that sign-in is not available yet; the form arrives in S2.
- **Browser tests:** `e2e/mock-api.mjs` is test infrastructure only. It serves contract-shaped Session fixtures for synthetic `@ats.example` users until S2 serves sessions; production code talks to `ACUBE_API_INTERNAL_URL`.

**INTERPRETATIONS:**
1. Menu items need an approved module plus either a contract operation or an approved code. These items are absent: Attendance, Leave & WFH, Timesheets, Payroll, Loans, Reimbursements, My assets (all reserved); Employee handbook, Help desk, Appraisal and Learning (no contract operation); My team and Reports (no code, or reserved).
2. The tenant system-admin section is labelled "Administration" (Users & roles, Settings). Platform administration is a separate zone and gets its own shell.
3. The theme control is in the sidebar footer menu, as the implementation guide states, not in the header as the prototype screenshot shows; written docs win over the prototype.

**DEFAULTS:**
1. Holiday calendar uses the `CalendarDays` icon; nav-icons.csv has no entry for it, and icons must be unique.
2. A grant with any scope shows its item.

**Tests:** vitest 25 (menu 8, session 5, sidebar 7 including axe and keyboard, tokens 2, harness 3). Playwright 32 passed and 4 skipped across 6 viewport and theme projects: session gate, employee and admin menus, collapse and persistence, theme switch, axe WCAG 2.2 AA, no sideways overflow. Screenshots are in `.project/implementation/evidence/p08f/`.

## IMP-043 — Owner approval of the P08-F shell (2026-12-10); OWNER

**OWNER (2026-12-10):** "go ahead", given in reply to the shell screenshot review. **INTERPRETATION:** it approves the P08-F W1 shell, with the KL-36 gaps as listed, and instructs work to continue. It does not authorise commits, pushes or actionlint; those were asked separately and need explicit words (IMP-008, KL-33).

## IMP-044 — P09 waits for the owner's approval of a worker design; INTERPRETATION

**Finding.** v16 §13 requires job tokens and a separate worker role before any worker exists, but specifies no mechanism. Every tenant policy is `TO acube_app`, and bindings require a user and a session. A worker binding therefore changes the tenant boundary, and this project changes that boundary only through reviewed proposals the owner approves. The mailer's outbox claim protocol is undecided (U-1), and so is a password-reset outbox kind (U-14).

**Done.** `.project/security/P09_BACKGROUND_JOBS_PROPOSAL.md` sets out recommended defaults D-1 to D-7: an `acube_worker` role; River in its own schema, where the app may only insert jobs; owner-defined maintenance functions; tenant jobs bound through single-use job tokens via `bind_job`; the retry policy; the worker process; notifications. It also lists the decisions needed: approval of the defaults, `job_token_seconds`, U-1 and U-14.

**Not done until approved.** The River dependency, the worker role, migrations and the worker command. Nothing approved needs a worker yet: email waits for U-1, exports for D11, and every other job belongs to a reserved module.

**Order.** The module slices do not depend on P09 (roadmap dependency column), so work continues with them.

## IMP-045 — Owner answers A10 to A23 (2026-12-10); OWNER

The owner asked to be questioned one at a time with recommendations, and chose the recommended option for each (table in the decision status addendum 2). Applied now, test-first:
- `db/security/install-approved-parameters.sql` installs 16 values. Every lifetime a migration requires is now installed. DB test 38 was red first; it checks that every required key is present.
- `ratelimit`: the four D7 P4 policies and `PasswordChangeFailedPerSession` (failures only). The test was red first (undefined), then green.
- The contract marks all seven policies `status: approved`; `docs/api/README.md` §4 has the tables.

Applied later, with the work they govern:
- P09 (D-1 to D-7; IMP-044 is lifted);
- the U-1 outbox protocol and the U-14 kind (mailer, with P09);
- D8 (uploads slice);
- D11 (audit export, needs P09).

R-DEL-1 to R-DEL-4 are accepted. **Commits** are authorised locally only: no push and no merge (KL-33 stays open).

## IMP-046 — P09 background jobs, worker least privilege and the outbox mailer (2026-12-10); DEFAULT and INTERPRETATION

Implements the approved P09 proposal (D-1 to D-7, IMP-045) and the U-1 outbox protocol and U-14 password-reset kind. Order of work: baseline attacks against the schema before 00012 (6 of 8 reproducible attacks succeeded), red database tests, migration 00012, green, then the Go adapter, worker and mailer, each test-first (`IMPLEMENTATION_TEST_EVIDENCE.md`, P09).

What was built:
- Roles `acube_worker` and `acube_mailer` (no replication, no members, CONNECT only) and migration 00012: schema `river` owned by `acube_owner`; job tokens and job bindings; purge functions; outbox lease, attempts and source columns; mailer claim and mark-sent; `app.auth_request_password_reset`.
- `internal/platform/jobs` (the River adapter, worker client, maintenance purge, safe logging, queue statistics), the `api worker` command with `LoadWorker`, and `internal/mailer` (store, OpenPGP decrypter, delivery step).

Interpretations, each where the proposal left the mechanism open:
1. **A separate `app.job_bindings` table.** Tenant policies read `app.tenant_bindings` only, so a worker connection is never seen by them. `app.bind_job` records the job's tenant and user for later functions. INTERPRETATION.
2. **`bind_job` takes the job's claimed company** (`p_tenant`) and refuses a token issued for another company, so a forged or mixed-up job cannot run against another tenant. INTERPRETATION.
3. **A token is consumed only when the job's transaction commits.** A failed job keeps its token for its retry. The token stays single-use, because the consuming UPDATE is atomic: tested with two connections. INTERPRETATION.
4. **`mailer_mark_sent` takes the lease ID.** A row reclaimed after its lease expired cannot be marked by the earlier holder. INTERPRETATION.
5. **The reset request writes its own audit** (`auth.password_reset_requested`) inside the function. The API must not also call `auth_record_unauthenticated_event` for it (KL-43). Recovery suppression mirrors `start_clearance`'s email-change rule. INTERPRETATION.
6. **Legacy outbox writers get source attribution from a trigger** (`a_outbox_source`), so the reviewed 00009 function bodies are not copied into a new migration. INTERPRETATION.
7. **River's schema is written by hand in its final v0.51.2 form**, so the migration is reviewable and owner-owned. A fidelity test compares it with River's own migrator, object by object, and runs River's `Validate`. INTERPRETATION.
8. **The API enqueues with its own INSERT** (an ID from the sequence, `ON CONFLICT DO NOTHING`), because `acube_app` holds INSERT only (D-2). A duplicate unique enqueue therefore reports `Duplicate: true` with no ID, and the provider contract was relaxed to allow that (never another job's ID). INTERPRETATION.
9. **River's reindexer is disabled**, because `acube_worker` may not REINDEX. River's default retention for finished jobs is kept. DEFAULT.
10. **Operating values:** purge every 15 minutes (and at start) in batches of 10,000; queue concurrency 4 (default) and 1 (maintenance); 30-second shutdown grace; statistics every minute; locale `en` for mail. These are engineering values, not business rules. DEFAULT.
11. **`internal/platform/jobs` is the one other package allowed to hold a pgx pool** (archtest): River's driver takes a `*pgxpool.Pool`, and the adapter touches only schema `river` and the purge functions. The mailer store takes a narrow query interface instead. INTERPRETATION.

## IMP-047 — S2 identity slice, unit W1: password hashing and policy (2026-12-10); DEFAULT

Slice 2 (identity) is split into units: W1 password hashing; W2 password sign-in; W3 session middleware, `getSession` and sign-out; W4 two-step verification; W5 reset, change password and my sessions; W6 the web sign-in screen (KL-37). The database functions already exist (00008, 00012); the slice is the Go and web side.

W1, `internal/identity/password`:
- Argon2id in PHC form, with the parameters stored in each hash (ADR-007). `Verify` reports when a hash is weaker than the current parameters, so sign-in can rehash it.
- **Parameters: 64 MiB, 3 passes, 4 lanes** (RFC 9106 §4, second recommended option). Accepted by the owner on 2026-12-10 as a provisional default (addendum below). OWNER.
- **Stored hashes are parsed strictly and bounded** (at most 1 GiB, 20 passes and 64 lanes; salt 8 to 64 bytes; key 16 to 64 bytes), so a corrupted row cannot exhaust the server. These are engineering limits. DEFAULT.
- `VerifyDummy` does the same work when no account matches, so timing does not reveal which accounts exist.
- `Check` applies BR-SEC-001 as approved: 12 to 128 characters (128 is the contract's maxLength), 3 of 4 classes, and not the email address. Caseless letters count with lower-case letters. INTERPRETATION.
- Tests and mutants: 12 of 13 killed. The survivor is equivalent: a dummy run with an empty password does the same Argon2id work.

**Owner decision addendum (2026-12-10).** The owner accepted Argon2id with 64 MiB memory and 3 passes as the **provisional implementation default**, and chose not to block slice 2 or W2 on the choice of production hardware. Recorded as decided:
- This is an accepted provisional engineering default.
- ADR-007's target of about 100 ms is **not verified**. Nothing in this repository claims it is met.
- Production acceptance requires benchmarks on production-class hardware, covering:
  - the latency of a single verification;
  - concurrent authentication throughput, including memory pressure (each verification holds 64 MiB).
- The cost parameters stay stored in each hash, and sign-in keeps the ability to rehash on success.
- The parameters are revisited when hosting hardware is selected (BR-INFRA-001). Tracked as KL-45.

## IMP-048 — S2 W2: password sign-in (2026-12-10); DEFAULT and INTERPRETATION

`signIn` is served by `internal/authn`, with `identity.SignInWithPassword`, `db.Auth` (acube_auth), `db.LoadSession` and `db.RecordAudit` (acube_app, under the new session's binding), and `cmd/api` wiring. The flow, in order:
1. The rate limits (D7 P3): failures per address (read first, counted on failure) and attempts per identifier (counted on every request). A refused request does no verification and touches no account.
2. The account lookup: exactly one row, or no account (BR-AUTH-004).
3. Argon2id verification, or the dummy verification for no account.
4. The status and lockout checks, done after the hash so they cost the same time.
5. The assertion; then `auth_sign_in`, which re-checks everything.
6. A session cookie, or a challenge cookie for two-step.
7. `auth.sign_in_succeeded` and the session body, in one bound transaction.

Interpretations and defaults:
1. **Every refusal is one 401 `invalid_credentials`**, written by `httpx.WriteProblem`. This covers a wrong password, unknown accounts, disabled, invited and suspended accounts, a malformed hash, no credential, and a lockout. A malformed stored hash is logged by type for operators. INTERPRETATION of the contract and ADR-007.
2. **`auth_sign_in` refusing after a correct password** (a change since the lookup, or "keep me signed in" for a privileged user) counts against the client address but not the account. INTERPRETATION.
3. **The per-identifier limit keys on the trimmed, lower-cased identifier**, so case changes do not reset it. INTERPRETATION.
4. **Scopes:** the database records only "all branches" or a branch list, so grants map to `all` or `branch`, and one permission held through several roles merges (all wins, branches combine). The `own`, `team` and `project` scopes have no data model yet. INTERPRETATION.
5. **Employee display name:** the preferred name, otherwise first and last name. INTERPRETATION.
6. **The challenge `expiresAt` comes from a Go constant** equal to the approved `two_step_challenge_seconds` (300). A test keeps the two equal; the database sets the real expiry. DEFAULT.
7. **The "keep me signed in" cookie lasts until the session's absolute expiry.** Otherwise the cookie is a browser-session cookie. DEFAULT.
8. **The assertion lifetime is the approved `assertion_max_seconds` of 60 (A6).** The trusted-device cookie arrives with W4, so sign-in passes none yet.
9. **Strict handlers get the request and writer through `httpx.Exchange`** (a strict middleware in `api.Routes`), because sign-in needs the client address and user agent and sets two cookies. DEFAULT.

## IMP-049 — S2 W3: session middleware, getSession and signOut (2026-12-10); DEFAULT and INTERPRETATION

`authn.withSession` is the session middleware the authenticated operations share. `getSession` and `signOut` are served.
1. **Order:**
   1. the cookie;
   2. for an unsafe operation, the CSRF token: exactly one `X-CSRF-Token` equal to the session-derived HMAC, checked before any database work (`session.ValidCSRF`, shared with `RequireCSRF`);
   3. the binding (`bind_session`);
   4. the per-session rate limit, keyed on the bound session ID, so a forged cookie never creates counters;
   5. the operation.

   DEFAULT.
2. **Refusals:** no cookie, or a cookie naming no valid session (unknown, revoked or expired, a disabled user, a suspended company), is the one 401 `unauthenticated`, and the stale cookie is cleared. A bad CSRF token is 403 `forbidden`. Database errors stay a generic 500, never a 401. INTERPRETATION of the contract.
3. **Activity (sliding idle expiry):** the design calls `app_touch_session` "only when the expiry is older than half the idle window, and then commits". The API cannot see whether the user is privileged, so it compares the remaining idle time with half of the company's *longer* idle window. That touches at least as often as the design requires, never less, and `app_touch_session` applies the user's own window and caps the expiry at the absolute expiry. A write operation touches inside its own transaction. A read touches in a separate short committed transaction, and only when due; if that touch fails, the read still succeeds and a warning is logged. INTERPRETATION.
4. **Sign-out** writes `auth.signed_out` (entity `session`) as the bound user, then revokes only the calling session, in one transaction, and clears the cookie. DEFAULT.
5. **Location:** the middleware lives in `internal/authn` while every authenticated operation does; it moves to a shared package when a second module needs it. DEFAULT.

## IMP-050 — TOTP parameters (2026-12-10); OWNER

RFC 6238 with HMAC-SHA-1, a 30-second period and 6 digits, accepting the current step and one either side. Recorded as BR-SEC-TOTP in `.project/BUSINESS_RULE_DECISIONS.md`. Nothing covered these before W4, so the question went to the owner instead of being settled as a default.

## IMP-051 — S2 W4a: two-step completion, field encryption and trusted browsers (2026-12-10); DEFAULT and INTERPRETATION

`verifyTwoStep` is served. W4 is split: W4a is completion and the trusted-device cookie; W4b is enrolment, removal, recovery-code regeneration and trusted-device management.
1. **Migration 00013** (fix-forward; design addendum below):
   - `auth_two_step_context` also returns the challenge's user and the authenticator's `confirmed_epoch`. `auth_complete_two_step` requires the assertion's `cv` to equal that epoch (11.17), but no function exposed it.
   - `auth_complete_two_step_recovery` takes the request ID and audits a wrong recovery code as `auth.two_step_failed` (Gate 1 F2). It counted the failure but did not audit it, and calling the failure function as well would have counted it twice.

   The catalogue fingerprint changes by that one signature (verified by diff). INTERPRETATION of the frozen design's intent.
2. **Field encryption (D4)**, `internal/platform/fieldcrypt`:
   - AES-256-GCM with a fresh 256-bit data key per value, wrapped by a versioned KEK.
   - A version-1 header (KEK ID, wrapped key) bound into the associated data, plus the caller's context.
   - One opaque `ErrOpen` for every failure.
   - Older KEK versions still open values; the current version alone wraps.
   - Development KEK from `ACUBE_FIELD_KEK_ID` and `ACUBE_FIELD_KEK_HEX`: exactly 32 bytes, distinct from every other key.

   DEFAULT within D4.
3. **TOTP secret context:** `acube-totp-secret-v1\x00<user id>`, so a secret copied to another user's row does not decrypt. An undecryptable secret is logged by type and refused like a wrong code, without counting against the user. DEFAULT.
4. **TOTP:** BR-SEC-TOTP (IMP-050). All three candidate steps are compared in constant time. The database enforces one use per step.
5. **Refusals:** a wrong, stale or missing code, a wrong recovery code, no, unknown, expired or consumed challenge, a lock, or a used step are all the one 401 `invalid_credentials`, and each counts against the client address (two-step failed-per-address, 30 per 15 minutes, D7 P3). A wrong TOTP code also calls `auth_record_two_step_failure` (counted and audited); a wrong recovery code is counted and audited inside the database. INTERPRETATION.
6. **Trusted-device cookie:** `__Host-acube_trusted_device` (Secure, HttpOnly, SameSite=Lax, Path /). It lasts 30 days, the approved trusted-browser maximum: companies may only shorten it (D6), and the database enforces each device's real expiry. Sign-in sends it to `auth_sign_in`, which honours it only for its own user. DEFAULT; the name is not in the contract, because it is not an authentication scheme.
7. **Success:** `auth.two_step_succeeded` is written as the new session's user. The session cookie is a browser-session cookie, because `finish_challenge` never keeps sessions; the challenge cookie is cleared.
8. **Origin:** the two-step POST is covered by the API-wide `RequireOrigin`. There is no CSRF token, because there is no session yet; the challenge cookie is SameSite=Lax and the endpoint accepts JSON only.

## IMP-052 — S2 W4b: two-step settings, enrolment, removal and trusted-browser management (2026-12-10); DEFAULT and INTERPRETATION, one item awaiting the owner

Served: `listMyTrustedDevices`, `forgetMyTrustedDevice`, `regenerateRecoveryCodes`, `startTotpEnrolment`, `confirmTotpEnrolment` and `removeTotp`. The owner asked overnight that open questions take the recommended default and be recorded; each item below says which it is.
1. **Migration 00014** (fix-forward; design addendum A-2026-12-10-W4b). Two read-only `acube_auth` functions taking the raw session token, under the same live-session conditions as `bind_session`:
   - `auth_pending_totp` returns the session user's unconfirmed authenticator, which the API needs to check the confirming code and to build the `totp_enrol` ctx `hex(sha256(ciphertext))`.
   - `auth_reauth_context` returns the user's password hash and version, and the confirmed authenticator with its version and locks, which the API needs to verify re-authentication before signing a `reauth` assertion (owner condition 1).

   They are on `acube_auth`, like `auth_two_step_context`, so `acube_app` still reads no password hash or secret (section 8). The internal `find_live_session` is owner only. The catalogue fingerprint changes by exactly these three (verified by diff). INTERPRETATION: the frozen design requires these assertions but gave no function to obtain what they are checked against.
2. **Contract change, awaiting the owner.** `removeTotp` now has a required body, `ReauthRequest` (`method` `password` or `totp`, with `currentPassword` or `otp`), and declares 403 and 422. ADR-007 #4 and `app_remove_totp` require a `reauth` assertion, but the contract had no way to send the credential. oasdiff reports this as breaking (`request-body-added-required`). VERSIONING.md requires the owner's explicit approval for a breaking change while there are no external clients. The operation was never served before (404), so no client can depend on the old shape. **Recommended: approve.** Until then, `check-breaking.sh` against `origin/develop` fails; the check was not weakened. `changeMyPassword` (W5) already carries `currentPassword`, so it needs no change.
3. **Rate limits:** start, confirm, regenerate and remove count against two-step `enrolment-per-session` (10 per hour, every request; D7 P3). The README lists enrolment and regeneration; removal is added because it re-authenticates and is a two-step setting. List is `standard-read`, forget is `standard-write`, as the contract says. DEFAULT.
4. **Enrolment:**
   - The secret is 160 random bits (RFC 4226 §4), shown once as unpadded Base32. It is stored encrypted under the user's TOTP context (D4).
   - `otpauth://totp/ACUBE%20HRMS:<email>?secret=…&issuer=ACUBE%20HRMS`, following the contract example. Algorithm, digits and period are omitted because they are the format's defaults and BR-SEC-TOTP's values.
   - `auth.totp_enrolment_started` is written by the handler.
   - Two-step already on: start is 409 `two_step_already_enabled`.
   - Confirm refusals are all one 422 on `/otp`, code `invalid`: wrong, stale or reused code, nothing pending, a replaced secret, or two-step already on. The contract declares only 422 for confirm.
   - Confirm signs `totp_enrol` (cv `-`). The database re-checks the ctx against the row it locks, so a concurrent restart is refused.

   DEFAULT.
5. **Removal (`removeTotp`):**
   - The session must have been two-step verified within the privileged idle window (`app_remove_totp`'s rule). The handler checks this first and answers 403 `recent_two_step_required`, so the client knows to verify again.
   - Then re-authentication. Wrong, missing or locked credentials, and a reused step, are one 422 on the method's field (`/currentPassword` or `/otp`), code `invalid`. 422 rather than 401, so a signed-in client does not treat it as a lost session.
   - Re-authentication failures do not feed the sign-in or two-step lockout counters (KL-51).

   DEFAULT and INTERPRETATION.
6. **Recovery codes:** regeneration needs a confirmed authenticator and a two-step-verified session (`app_regenerate_recovery_codes`); otherwise 409 `two_step_not_enabled`. DEFAULT.
7. **Trusted browsers:** the list shows only devices neither revoked nor expired, newest first. Forget answers 204 only when this transaction revoked the device (the function stamps `revoked_at = now()`). Another user's device, an unknown one, or one already forgotten is the one 404. Success is audited as `auth.trusted_device_revoked`, entity `trusted_device`. DEFAULT.
8. **New error codes** (compatible, ERRORS.md): `two_step_not_enabled` and `two_step_already_enabled` (409), and `recent_two_step_required` (403).

## IMP-053 — S2 W5: password reset, password change and my sessions (2026-12-10); DEFAULT and INTERPRETATION

Served: `requestPasswordReset`, `confirmPasswordReset`, `changeMyPassword`, `listMySessions` and `revokeMySession`.
1. **Reset request:** always 202 with no body. The identifier limit (3 per hour, keyed by the sign-in identifier scope, so case and outer spaces do not make a new key) and the address limit (10 per hour) both count every request. A limited request is answered the same and never reaches the database (docs/api/README.md §4). The database issues the token, queues the email and writes the one audit (KL-43). DEFAULT.
2. **Reset confirm:** the address failures-only limit (10 per 15 minutes) is read first. An unknown, used or expired token is one 422 on `/token` and counts as a failure. A live token's new password is judged by BR-SEC-001: the company minimum, the maximum, 3 of 4 classes, and not the email (`password.Check`). Such a refusal is 422 on `/newPassword` (`too_short`, `too_long`, `invalid` or `not_allowed`); it does not use up the token and is not counted. The database revokes every session and trusted browser and audits. DEFAULT.
3. **Migration 00015:** `auth_password_reset_context(token)` (`acube_auth`, read-only) returns the live token's company minimum and account email. Without it the API could not apply BR-SEC-001 on reset, because the token alone names the company. Found by the supplementary review (CX-S2W5-R1 #1), fixed test-first. INTERPRETATION of the frozen design's intent.
4. **Change password:** re-authentication with the current password (the W4b `reauth` helper and a `reauth` assertion). BR-SEC-001 is checked against the company minimum and the user's email. The failures-only rule `password-change-failed-per-session` (5 per 15 minutes, owner) is read before the work and counted on a wrong current password or a database refusal. `withSession` now reads failures-only rules with `Blocked`. `app_change_password` revokes every session and trusted browser (D10) and returns a replacement session that keeps the old absolute expiry and keep-signed-in. The handler sets it as the cookie: persistent until the absolute expiry when kept, otherwise a browser-session cookie. DEFAULT.
5. **My sessions:** the list shows live sessions only (not revoked, idle or absolute-expired), most recently used first, with `current`. Revoke answers 204 only when this transaction revoked a live session of the caller; anything else is the one 404. It is audited as `auth.session_revoked` (entity `session`), and revoking the current session clears its cookie. DEFAULT.

## IMP-054 — S2 W6: web sign-in, two-step, password reset and sign-out (2026-12-10); DEFAULT and INTERPRETATION

1. **Same-origin forwarding (ADR-007):** `apps/web/proxy.ts` (Next.js 16 renamed middleware to proxy) forwards `/api/v1/*`, and nothing else under `/api`, to `ACUBE_API_INTERNAL_URL`, read at run time. Build-time `next.config` rewrites were not used, because they would fix the API address into the build. The mapping (`features/session/api-forward.ts`) sets only the path and query on the configured origin, so no request can choose the host. Any other `/api` path is a 404 from the web app. The API still makes every check (Origin, CSRF, session, permission, tenant). DEFAULT.
2. **Screens:** sign in (16-01) with "Email or employee ID" (BR-AUTH-004), show or hide password, a "Keep me signed in" switch, and "Forgot password?". A two-step step follows when the API asks: authenticator code or recovery code, and "Trust this browser". Password reset follows 16-04-c1 (X-33): request, the generic "Check your email", the new password with confirmation, an expired or used link, and done. Sign-out is in the user menu. DEFAULT, following the approved design.
3. **Refusals and limits:** every credential refusal is one message ("That email, employee ID or password isn't right"; "That code isn't right"). A limit shows only the wait, from `Retry-After` rounded up to minutes. Any other answer, or a network failure, is "Something went wrong". A refused password is cleared; the identifier is kept. DEFAULT.
4. **Reset link format:** `/reset-password#token=<token>`. The fragment never reaches a server log or a Referer header. The page reads it once, removes it from the address bar and history, and sends `Referrer-Policy: no-referrer`. The email template, held by the email provider and not in this repository, must build this link. The mailer gives it the raw token as `token` (KL-57). DEFAULT.
5. **Password-rule messages:** the hint repeats the design text ("At least 12 characters…"), which is always true because the company minimum is 12–128 (00002). A `too_short` refusal says the company asks for a longer password, so the screen never shows a number the company may have raised. DEFAULT.
6. **After sign-in:** a full page load at `/`, so the server reads the new session. There is no return-to parameter, so a link cannot send anyone elsewhere (no open redirect). A signed-in visitor to `/sign-in` goes to `/`. If the API cannot be reached, sign-in still shows its form. DEFAULT.
7. **Sign-out:** `signOut` with the session's CSRF token, which the server shell passes down. On 204 or 401 it goes to sign-in. On any other answer the menu says "Couldn't sign out. Try again" and does not pretend. DEFAULT.
8. **Not shown yet:** Google single sign-on, because the API does not serve `/auth/oidc/google/*`; the holiday card and header links (Holidays, Help, New joiner), because they have no API and X-25 allows no tenant identity before sign-in; and the session idle time in the footer, because it is a per-company setting. The photo panel shows from 1024px; below 640px the card is the full width less 16px each side (responsive-behavior.md, KNOWN-GAPS A3). DEFAULT.
9. **Components:** shadcn-style `Label`, `Switch` and `Checkbox` over the existing `radix-ui` package; no new dependency. Controls use `--ac-input` as their border (candidate r1, WCAG 1.4.11) on the card background. The sign-in card's turning conic-gradient border (interaction spec §18) stops under reduced motion. DEFAULT.
10. **Browser tests against the real API (KL-37):** `playwright.real-api.config.ts` runs the journeys against the production web build and the real Go API. The API is served by the integration test `TestServeForBrowserTests`: it runs only when `ACUBE_E2E_API_ADDR` is set, listens on loopback only, uses a fresh synthetic test database, and stops on `POST /__e2e/shutdown` from the global teardown, so the database is dropped. It runs in two projects (desktop-light as `ATS-000001`, mobile-dark as `bala@tenant-b.example`) because of the per-identifier sign-in limit. The shell's permission-menu tests still use the mock, because the fixtures hold no administrator grants. INTERPRETATION.

## IMP-055 — S2 W7: local demo for manual testing (2026-12-11); DEFAULT and INTERPRETATION

The owner asked for the finished features to be ready for testing. Nothing let them sign in by hand: the fixture users exist only inside test databases, and running the API needs roles, passwords and keys that only the tests create.

1. **The demo is test code:** `pnpm demo` (`scripts/demo.mjs`) runs the integration test `TestServeDemo`, which serves the real API handlers over a fresh copy of the synthetic test database, as `TestServeForBrowserTests` does. The demo password and keys exist only in files behind the `integration` build tag, so none of them can be compiled into the API or reach a deployment. A persistent seeded development database was rejected: it would need role passwords and keys in `.env.local` and a seed command in shipped code. DEFAULT.
2. **Temporary data:** the database is dropped when the demo stops (Ctrl+C, the launcher's shutdown call with a per-run secret, or 8 hours, `ACUBE_DEMO_TTL`). The API catches the interrupt (`signal.Notify`), so its cleanups run. `go test` waits for its child when interrupted. DEFAULT.
3. **Reset links in the terminal:** the real outbox mailer runs with the demo's private key and a console sender. Password-reset emails print their `/reset-password#token=` link; other kinds print only their kind and recipient, because their screens do not exist. This is a synthetic local database, so printing a token to the developer's own terminal is acceptable. INTERPRETATION.
4. **Shared serve loop:** `serveConfig` and `serveUntilStopped` serve both the browser-test server and the demo: loopback address only, a shutdown secret of at least 16 characters compared in constant time, and Ctrl+C handling (new for the browser-test server too). DEFAULT.
5. **Web app:** the production build (`pnpm demo`) by default, or `next dev` (`pnpm demo --dev`). Port 3000 matches the documented origin. pnpm runs through the shell with fixed command text and a numeric port. DEFAULT.

## IMP-056 — S2 W8: My profile · Security (2026-12-11); DEFAULT and INTERPRETATION

1. **Route:** `/me/profile/security`, the Security tab of 01-11-c1. `/me/profile` redirects there until the Overview and Bank & IDs tabs arrive with S6, because `getMyProfile` is not served yet. The tab strip shows only Security. INTERPRETATION.
2. **Sections** follow 01-11-c1 and security-and-access.md §14: signed-in sessions (this browser marked "Current", "Sign out" for the others), trusted browsers ("Forget"), password ("Change password", inline), and two-step verification (status; turn on, new recovery codes, remove authenticator). Each list loads in the browser with loading, error with retry, and empty states. Nothing is optimistic (rule 0.5): rows go only after the server answers. DEFAULT.
3. **Not invented (rule 9):** the design's "Last changed", "Added on" and "8 left" values, and "Required for your role", have no contract field, so they are not shown. Trusted browsers have no user agent in the contract, so they are listed as "Trusted browser 1, 2…" with their dates (KL-63). INTERPRETATION.
4. **Device names** come from the session's user agent ("Chrome on Windows"), for display only. Dates use the company's time zone (`Session.organization.timezone`) in en-IN, 24-hour, matching the design ("8 Dec 2026, 09:02"). DEFAULT.
5. **Enrolment** shows the key grouped in fours, with "Copy key" and an `otpauth://` link for phones. There is no QR code: drawing one needs a new dependency (KL-62). The six-digit code is checked for shape before it is sent. Recovery codes appear once, with "Copy codes", and stay until "I've saved my codes". DEFAULT.
6. **Re-authentication for removal:** password or authenticator code (`ReauthRequest`). A 403 (no recent two-step sign-in) and a 409 on new codes both say to sign in again with the authenticator. Generating new codes asks for confirmation first, because the old codes stop working. DEFAULT.
7. **Changes that alter the session reload the page:** a password change (new session cookie and CSRF token), turning two-step on (other unverified sessions are revoked) and turning it off. The page reloads with `?done=password|two-step-on|two-step-off`. Only those three values show a message, and the query is removed from the address bar after the first load. DEFAULT.
8. **Danger button:** the design system has no filled danger button that keeps contrast in dark mode (white on the dark theme's light red fails WCAG 1.4.3), so "Remove two-step verification" uses the soft error pair (`ac-error` on `ac-error-soft`). DEFAULT.
9. **One main landmark:** the shell's `SidebarInset` rendered a `<main>` and every page rendered another inside it (since P08-F). `SidebarInset` is now a `<div>` and each page owns its `<main>`. `e2e/checks.ts` asserts exactly one main landmark on every checked page. A pre-existing defect, fixed. DEFAULT.
10. **Browser journeys against the real API:** `e2e/real-api/security.spec.ts` signs out a second browser's session, refuses a wrong current password, and changes the password. It then turns two-step on with a code computed from the shown key (RFC 6238 in the test), regenerates codes, signs in with a fresh code, refuses a wrong password, and removes the authenticator. Each journey restores the fixture user. This closes KL-58. INTERPRETATION.

## IMP-057 — Owner approval of the `removeTotp` contract change (2026-12-11); OWNER

1. The owner approved KL-52 on 2026-12-11 ("approve KL-52 and continue"): `DELETE /me/two-step/totp` requires a `ReauthRequest` body (IMP-052 item 2). VERSIONING.md allows a breaking change within `v1` with the owner's explicit approval while there are no external clients. OWNER.
2. **Recording it:** `openapi/approved-breaking-changes.txt` lists the change with its approval, and `check-breaking.sh` passes it to oasdiff as `--err-ignore`. Only that change on that operation is ignored. The self-test runs with the list in effect, and a second, unapproved break was checked to still fail. Entries are removed once `develop` carries the change. DEFAULT.

## IMP-058 — S2 W9: accepting an invitation (2026-12-11); DEFAULT and INTERPRETATION

Owner directive of 2026-12-11 ("Full autonomous product completion"): build every documented module without phase gates; routine decisions are taken as defaults and recorded. OWNER. (The directive also authorises a configurable, researched statutory engine for payroll; this supersedes "payroll stays blocked" in AGENTS.md once rules are recorded as versioned configuration with sources. OWNER.)

W9 serves `inspectInvitation` and `acceptInvitation` and the 16-03-c1 screen at `/invitation`:
1. **Migration 00016** `app.auth_invitation_context(token)`: for an open invitation (the conditions of `find_open_invitation`), the company's `password_min_length` and the invitee's email, `acube_auth` only, read-only; so BR-SEC-001 applies to the first password as it does on reset (IMP-053). Design addendum A-2026-12-11-W9. DEFAULT.
2. **Refusals:** an unknown, expired, revoked, accepted or suspended-company invitation is one 404 on both operations (design §8: "one generic message"); each counts against the credential-recovery failure limit per address (10 per 15 minutes, D7 P3), shared with reset confirmation. A refused password does not count and leaves the invitation open. INTERPRETATION.
3. **Methods:** the database offers password and Google; the API answers only the methods this server serves, so `["password"]` until Google sign-in exists. No invitation cookie is set for the same reason (KL-67). INTERPRETATION.
4. **Audit:** `auth_accept_invitation` writes `auth.invitation_accepted`; the API writes no second row (`openSession` with no action). DEFAULT.
5. **Session:** a browser-session cookie (not "keep me signed in"). DEFAULT.
6. **Screen:** the token is read from the URL fragment once and removed; the invitation is checked before anything is shown; the expiry is shown in IST because `InvitationSummary` has no time zone; success goes to `/`. DEFAULT.
7. **Test hooks:** the demo queues one invitation (Chitra C, `chitra@tenant-a.example`) through the real outbox, so its link prints in the terminal; the browser-test and demo servers accept `POST /__e2e/invite` with the shutdown secret, to create an invitation for a journey. Test infrastructure only. DEFAULT.

## IMP-059 — S5: organisation settings, branches, departments, designations and holiday calendars (2026-12-11); DEFAULT and INTERPRETATION

Serves the 15 organisation operations (ORG-003 to ORG-006, HR-015) and `listMyHolidays` (PORT-003), with screens for 02-02, 02-03 (departments and designations), 03-08, 15-01-c1 and 01-06.
1. **Database (migration 00017):** restrictive `write_permission_*` policies make inserts, updates and deletes on departments, designations, organisation settings, holiday calendars and holidays need the matching permission (`organization.structure.manage`, `organization.settings.manage`, `holidays.calendar.manage`), checked by `app.current_user_has_permission` inside the tenant policy. Branches keep their definer functions. DELETE is revoked on departments, designations and calendars (records are deactivated, never deleted), and INSERT and DELETE on organisation settings (one row per company, created with it). `db/tests/47` covers each table. `db/tests/02` gives its user a structure role so the tenant checks still run, and a foreign delete now fails with 42501. DEFAULT.
2. **Module architecture:** `internal/module` holds what every module handler needs: `Need` (403), SQLSTATE translation (ACB04→404, ACB06→412, 22023/23514→422, 23505→409, 23503→422, 42501→403), the ETag, refusals. `internal/serve` composes the API from the identity handlers and each module's handlers; a module type never embeds `api.Unserved`. `internal/apitest` builds the full API for integration tests in any package. The demo and browser-test servers moved to `internal/serve`, so they serve every module. DEFAULT.
3. **Versions:** the ETag is the record's `updated_at` in microseconds, quoted. A change needs `If-Match` (428 without, 412 when stale). DEFAULT.
4. **`version` on listed records (contract change, additive):** `Branch`, `Department` and `Designation` carry `version`, the same value as their ETag. List answers carry no ETags and the contract has no single-record GET, so without it a screen could not send `If-Match` for a row. The breaking-change check passes. INTERPRETATION.
5. **PATCH null versus absent:** a field sent as `null` clears it (branch city or state; a department's parent, which moves it to the top level); a field left out stays as it was. The generated Go types hold both as nil, so the contract middleware records which top-level fields the body named (`httpx.BodyHas`). DEFAULT.
6. **My holidays:** published calendars of the year only, organisation-wide plus the calendar of the branch of the caller's current position (started, not ended); a user without a position sees organisation-wide holidays. A published calendar's holidays are read-only in the database too (draft-only policies). INTERPRETATION.
7. **Settings screen:** checks values against the approved BR-SEC-001 limits that the database holds (D6: lockout threshold 1 to 5, windows and locks at least 15 minutes, wrong codes 1 to 3, idle 1 to 30 privileged and 1 to 480 other, absolute 1 to 12 hours, keep-signed-in and trusted devices 0 to 30 days, password length 12 to 128), sends only changed values, and is view-only without `organization.settings.manage`. DEFAULT.
8. **Menu:** an item shows only once its page exists (`BUILT_ROUTES`). A link to a missing page is a dead end. The Next.js router's segment prefetch of a missing route also held a browser connection unanswered; five such links on one page stalled its API calls in Chrome, which allows six connections per host (KL-69). DEFAULT.
9. **Demo data:** `apitest.SeedDemo` renames Tenant A to Acubetech Solutions Pvt Ltd, makes Asha A the organisation admin, adds branches (Chennai head office, Coimbatore, Bengaluru, Pune), departments with two sub-departments, nine designations, a published 2026 calendar (illustrative dates, not a government notification) and a 2027 draft, and gives Asha a current position at Chennai. `SeedBrowser` adds an organisation admin to each fixture company for the browser journeys. Synthetic data only. DEFAULT.
10. **Idempotency keys:** the create operations accept `Idempotency-Key` as the contract allows, but it is not stored yet (KL-70). DEFAULT.

## IMP-060 — S3: users, roles, grants and sign-in status (2026-12-11); DEFAULT and INTERPRETATION

Serves the nine access operations (`listPermissions`, `listRoles`, `listUsers`, `listUserRoles`, `grantUserRole`, `revokeUserRole`, `disableUser`, `enableUser`, `revokeUserSessions`; AUTH-013, RBAC-001 to RBAC-006) in the new `internal/access` module, with the Users & roles page (04-01 roles and permissions, 04-02 a person's access, 04-03 grant a role).
1. **The database decides every change (reviewed: CL-S3-1).** The handlers call the approved delegation functions (00009: `admin_grant_user_role`, `admin_revoke_user_role`, `admin_set_user_status`, `admin_revoke_user_sessions`) and map their `action_outcome`: done gives 200, 201 or 204; pending gives 202 `PendingRequest`; refused gives 403 with the reason as `code`; conflict gives 409 with the reason; invalidated gives 409 `invalidated`. A refusal is recorded by the function (`user.action_refused`), so the transaction COMMITS before the 403 is sent. An integration test fails if the refusal rolls back. DEFAULT.
2. **Contract changes (additive, Stage D answer 4 and INTERPRETATION):** `grantUserRole` and `enableUser` may answer 202 `PendingRequest {requestId, status: pending}`, because a sensitive or admin-making grant, and re-enabling a protected user, become requests for a second approval (v16 11.12 and 11.13). `Permission.sensitive`, `Role.mayAssign` (codes the role may assign) and `Role.version` are required fields. `Role.permissions` lists the use codes (scope all, no branches: scope belongs to each grant). `grantUserRole` declares scopes `[branch, all]` with its resource check. The 403 and 409 codes are listed in each operation's description and in `docs/api/ERRORS.md`. The breaking-change check passes. INTERPRETATION.
3. **Migration 00018 (reads):** three definer functions granted to the API role. `app.permission_catalogue()` lists tenant codes with their sensitivity. `app.users_with_two_step(uuid[])` needs `users.view` and answers only for the caller's company. `app.current_user_covers_user(code, user)` is false for another company's user, and otherwise checks the code's branch scope against the user's employee branch. `db/tests/48` covers them; the catalogue fingerprint test records the three. DEFAULT.
4. **People list:** keyset paging over (lower display name, id), with an opaque cursor (an invalid one gives 422 `cursor`). The search matches name or email with LIKE escaping, and the status filter is applied in SQL. Rows are limited to users the caller's `users.view` scope covers, so a branch-scoped viewer sees their branches' people only. DEFAULT.
5. **Permission scopes come from the contract:** `listPermissions` takes each code's scopes from the union of `x-acube-authorization` scopes on the operations that use it, so the catalogue cannot disagree with enforcement. DEFAULT.
6. **Screens:** roles show use and may assign as separate columns, with sensitivity from the catalogue. A person's access shows effective permissions (the union of grants, with branch scope and the roles they come from) and the grants. Grant asks for a role and all or selected branches. It warns that a role with sensitive codes needs a second approval (the label becomes "Request approval"), and it shows the server's answer: granted, request created, or the refusal's reason. Revoke, sign out everywhere and disable each ask to confirm; disable needs a reason. Your own access shows a notice and no actions. Any grant, including Employee, can be revoked when the database allows it: an earlier draft blocked revoking Employee in Go, a rule no approved document states, and it was removed after review (CL-S3-1 #4). Nothing is optimistic: lists reload after each change. DEFAULT.
7. **Disable reason:** asked for and sent as the contract requires, but not stored: the database function takes no reason, and audit names and fields are a closed, approved list (KL-74). DEFAULT. *Superseded by D-06 (2026-12-20, Z-06, migration 00109): disabling and enabling name a reason from a fixed list, audited as `reason_code`; an optional note of up to 500 characters is kept only in the status history (`user_status_changes`), read by holders of users.manage covering the person. `user.enabled` and `user.disabled` carry `reason_code` and nothing else: `request_id` was considered for an approved re-enable but is not an approved field for these names, and the history row links the request instead.*
8. **Demo and browser seeds:** both fixture companies get the default roles. A company owner (`owner@tenant-a.example`, `owner@tenant-b.example`) holds the real Organization admin role, so an active administrator remains (11.17); without one, every revoke and disable is refused (`delegation_last_admin`). The journeys' administrator and the demo's Asha administer with a non-privileged test role: the organisation codes plus `users.view`, `users.manage`, `access.roles.view` and `access.roles.assign`, and may assign for the Employee and Project manager codes. So no two-step sign-in is needed, and HR is refused (`delegation_missing_may_assign`), which the journey shows. A colleague, Chitra C, has the Employee role. Synthetic data only. DEFAULT.

## IMP-061 — S6a: employee records, directory and positions (2026-12-11); DEFAULT and INTERPRETATION

Serves the six employee operations (`listEmployees`, `getEmployee`, `createEmployee`, `updateEmployee`, `listEmployeePositions`, `changeEmployeePosition`; HR-001, HR-002, HR-004) in the new `internal/employees` module, with the Employees directory (03-02) and a person's profile for HR (01-02 layout: header, key facts, Overview and Employment tabs).
1. **The database writes.** Create, edit and position change call the existing functions (`app_create_employee`, `app_update_employee`, `app_change_employee_position`), which check permission and branch scope again, issue the employee ID from the company's sequence and write the approved audit events. The handlers add 422 field answers first (unknown or other-company branch, department, designation or manager: `not_found`; a manager who is the employee: `self`; a closed branch: `inactive`, owner rule G1R-F6; a new position not after the current one: `not_after_current`). DEFAULT.
2. **The business date is computed inline.** `app.company_today` is internal and the API role cannot execute it, so reads use `(now() AT TIME ZONE t.timezone)::date` from `tenants`. This is the same computation, and row-level security shows only the caller's company. A position is "in effect" when `effective_from <= today < effective_to`. DEFAULT.
3. **Read scope (migration 00019).** The directory (`employees.directory.view`) is company-wide, as HR-004 describes, and shows no personal data: name, ID, work email, status and today's position. A record and its positions need `employees.records.view` covering the employee's branch today, via `app.current_user_covers_employee(code, employee)`, which is false for another company's employee. Out of scope answers 404, not 403, so that existence does not leak. An employee with no position today is covered only by an all-branch grant. `db/tests/49` covers it, and the catalogue fingerprint records it. The contract's `team` scope (a manager's reports) cannot be expressed by `user_roles` yet (KL-80). DEFAULT.
4. **Directory paging.** Keyset paging over the chosen sort (last name, first name and id, or employee code and id, ascending or descending). The opaque cursor carries its sort, and a cursor from another sort answers 422 `cursor`. Search matches name, preferred name or employee ID, with LIKE characters escaped; the contract asks for 2 or more characters. Status, branch and department filters apply to today's position. DEFAULT.
5. **Edits.** `updateEmployee` needs `If-Match` (412 when stale). A field present as `null` clears it (middle name, preferred name, work email, mobile, birth date); an absent field is unchanged. The screen sends only changed fields. DEFAULT.
6. **Fixture correction.** The fixture companies' employee ID sequences started at 1 while ATS-000001 and TBX-000001 already existed, so the first create collided (409). They now start at 2, and the full Go and database suites pass with it. The demo company adds twelve fictional people (ATS-000101 to ATS-000112) with positions across its branches and a reporting line, and its sequence continues at 113. The journeys' administrator and the demo's Asha get `employees.directory.view`, `employees.records.view` and `employees.records.manage` in their test role. Synthetic data only. DEFAULT.
7. **Screens.** Directory: status buttons (All, Active, Probation, On notice, Exited), search, branch and department filters (active ones, when the caller can read the structure), sort, Show more, and Add employee for records managers. The new person's ID is shown on success, and the message points to invitations, which come in S6b. Profile: header, key facts (work email, mobile, reports to, ID, joined), Overview (personal details, sign-in account yes/no), and Employment (position history newest first, marked Current, Scheduled or Past, plus Change position, which starts from today's position). Edit details uses the record's version and keeps the new version after a save. Nothing is optimistic. The manager picker offers the first 100 people in the directory (KL-81). INTERPRETATION of 03-02 and 01-02.

## IMP-062 — S6b-1: bank accounts and sign-in invitations (2026-12-11); DEFAULT and INTERPRETATION

Serves `listEmployeeBankAccounts`, `addEmployeeBankAccount` and `inviteEmployee` (HR-005, HR-009, SEC-004) and adds them to the employee profile: a Bank accounts tab and Send or Resend invitation.

1. **Bank account numbers are sealed with the field cipher (D4).** The context is `acube-bank-account-v1`, the company and the row ID; the API generates the ID, a UUIDv7. A ciphertext copied to another row does not open. Only the last four digits are stored in clear and answered. The full number is never answered, logged or kept by the screen after it closes. Validation: 4 to 34 digits; an IFSC of 4 letters, 0, then 6 letters or digits (the contract's and the table's patterns). Bank-specific checks are not defined (contract note). DEFAULT.
2. **Migration 00020: scope in the database too.** Restrictive policies limit `employee_bank_accounts` for the API role:
   - reading needs `employees.bank.view` or `employees.bank.manage` covering the employee's branch today;
   - adding needs `employees.bank.manage`;
   - only `is_primary` may change (column grant), and nothing is deleted.

   The policies use `app.bound_user_covers_employee`, which is false when unbound instead of raising. `db/tests/50` covers it, red first: before 00020 a branch manager saw another branch's account. In `db/tests/02` the cross-company bank insert is now refused by the policy (42501) before the composite foreign key, so the key is asserted separately as the owner (23503). Both protections stay tested. DEFAULT.
3. **A primary account.** Marking one primary clears the flag on the others in the same transaction; the unique index allows one primary. The add dialog offers primary for a person's first account. The contract defaults `isPrimary` to false, and the screen does not say what the primary account is used for: payroll rules are not approved. DEFAULT.
4. **Audited reads.** `listEmployeeBankAccounts` declares `x-acube-audit: employee.bank_accounts_viewed`, so the read writes its event in the same transaction. A new `AuditedRead` (authn, module) commits without the CSRF check, because a GET carries no token. It refuses any method but GET and HEAD before touching the database, so it cannot carry a change. A unit test asserts the refusal, and it fails with the guard removed. Writes keep the CSRF check unchanged. DEFAULT.
5. **Invitations** (HR-005) use the approved `app.admin_issue_invitation`:
   - **No account yet:** a new invited account with the work email and the display name, then linked by `app.admin_link_employee_user`. *Superseded by Z-07 (D-05, 00110): one call, `app.admin_invite_employee`, creates the account from the record, links it and grants the Employee role only. The role is scoped to the employee's branch, the least access inside every inviter's scope (DEFAULT). It is granted only while it has no sensitive use code and no may-assign right; otherwise the account starts with no role and the role rules apply. The invitation's branch is the current position's, or for a joiner who has not started, the first position's. A re-send to an invitee holding only that basic role needs no dominance, because the inviter could have created exactly that account. `user.invited` gains `employee_id`, which D-05 requires ("audited with the sender and the employee"); the grant is audited as `user.role_granted`. The `invitation_refused` message no longer mentions all-branch grants.*
   - **Linking function:** designed in TENANT_CONTEXT_DESIGN ("Employee links", 11.19) and named by 00008 as the only way to link, but not built until now; 00020 builds it exactly as designed, plus the contract's branch-scope check. It writes no audit event of its own, because the approved names have none, and `user.invited` records the invitation.
   - **Invited, not yet accepted:** a re-issue, which revokes the earlier invitation.
   - **Expiry:** the approved `invitation_max_seconds` (604800, owner approval A12).
   - **Answers:** 202 with the email and expiry. 409 `already_signed_in` (an active account), 409 `no_work_email`, and 409 `invitation_refused` for the database's single refusal (an email used by any account, or a new account without an all-branch invitation grant), so no answer reveals another company's accounts. The email goes through the existing encrypted outbox and mailer. INTERPRETATION of "Creates the sign-in account if needed".
6. **Seeds.** The journeys' administrator and the demo's Asha also hold `employees.invitations.create`, `employees.bank.view` and `employees.bank.manage` in their non-privileged test role (KL-79). The bank codes are sensitive, and a real role holding them needs two-step sign-in. Synthetic data only. DEFAULT.
7. **Profile fixes.** Any reload of a profile drops the copy an edit answered with, so an invitation or position change after an edit shows the server's record. The real-API journey found this (edit, then invite: "Resend" did not appear), and a component test now covers it. Position states show "Current", "Scheduled" or "Past": `StatusPill` gained an optional label, because "Current" had shown as "Active". DEFAULT.

## IMP-063 — S6c: My profile, own record and own bank accounts (2026-12-11); DEFAULT

Serves `getMyProfile` and `listMyBankAccounts` (PORT-002, HR-009; permission `self`) and replaces the temporary redirect of `/me/profile` to Security (IMP-056). There are three tabs: Overview, Bank & IDs, and Security.

1. **Own bank accounts in the database (migration 00021).** 00020's restrictive read policy gains one case: the account belongs to the employee linked to the bound user. Writes are unchanged: people do not add or change their own accounts. `db/tests/51` was red first: before 00021 the own account was hidden. A colleague's account stays hidden, and an unbound caller sees nothing. No function changes, so the catalogue fingerprint is unchanged. DEFAULT.
2. **Read-only.** Self-service edits and bank changes wait for BR-APR-001 (HR-008, contract descriptions), so each tab says to ask HR. A person with no linked employee record sees their account email and an explanation. The record view shows only the directory fields the contract returns (`EmployeeSummary`): name, status, position, manager, work email and ID. DEFAULT.
3. **Tabs.** A shared header (`MyProfileHeader`) links Overview (`/me/profile`), Bank & IDs (`/me/profile/bank`) and Security. The layout and real-API specs that relied on the old redirect now open Security directly. Statutory identifiers come with payroll (KL-82). DEFAULT.

## IMP-064 — S11: clients, projects, assignments and billing rates (2026-12-11); DEFAULT and INTERPRETATION

Serves the 15 operations of `projects.yaml`, `billing.yaml` and `listMyAssignments` (PRJ-001 to PRJ-004, PRJ-007 with BR-PRJ-001). The web gains Clients & projects (`/projects`, with a projects tab and a clients tab), a project page (`/projects/{id}`) with its assignments and billing rates, and My projects (`/me/projects`).

1. **Scope (INTERPRETATION, DEFAULT).**
   - The contract's scopes are `project` and `all`, and `team` for reading assignments. A grant has only branches and no scope of its own (KL-80).
   - So a grant for all branches is all scope, and a grant limited to branches is project scope. Project scope covers the projects whose manager is the caller's own employee record.
   - Team scope for reading assignments covers the caller's direct reports in the position in effect today.
   - Clients and billing rates need all scope.
   - A project outside the caller's scope answers 404. Creating or reassigning a project that would leave the caller's scope answers 403.
2. **In the database (migration 00022).**
   - Two definer functions are added, `app.bound_user_all_scope(code)` and `app.bound_user_covers_project(code, manager)`. Both are false when unbound.
   - Restrictive policies scope the inserts and updates of clients, projects and assignments, and every read and write of `project_assignment_rates`. Rates are visible only to all-scope holders of `projects.billing.view` or `projects.billing.manage`.
   - Column-level UPDATE grants keep codes, client, project, employee, start dates and rate amounts fixed. Nothing is deleted.
   - `db/tests/52` was red first. `db/tests/06` now expects an ordinary employee to see no rates (the owner still sees them).
   - Reads of clients, projects and assignments stay company-wide in the database (internal data, no money). The API narrows them by scope.
3. **Contract change (additive, the S5 precedent).** `Client`, `Project` and `Assignment` carry `version`, the same value as their ETag. Lists have no ETags, and clients and assignments have no single-record GET, so a screen could not otherwise send `If-Match`. oasdiff reports no breaking change.
4. **Rates.**
   - Setting a rate locks the assignment and ends the open rate on the new rate's start date.
   - A start on or before the open rate's start is a 409 `overlapping_rate`, and so is an overlap with later rates (the exclusion constraint).
   - Non-billable work is a 409 `not_billable`.
   - The currency is any ISO 4217 code, as in the contract. The web pre-fills INR (DEFAULT, a convenience; nothing restricts it).
5. **Other defaults.**
   - A new project needs an active client.
   - Allocation is above 0 and up to 100 per assignment, and is not limited across projects (contract). My projects warns when today's total is over 100%.
   - Assignments have no billable default: the dialog makes you choose (BR-PRJ-001).
   - Hours logged and project budgets against hours wait for timesheets (S12).
   - The project manager dashboard (PRJ-005) and resource planner (PRJ-006) are not built (KL-87).
6. **Demo.** There are three clients, three projects (Karthik Raman manages two), seven assignments and four illustrative rates. The journeys' administrator and the demo's Asha hold every project and billing code, for all branches.

## IMP-065 — S4: audit log and notification inbox (2026-12-11); DEFAULT and INTERPRETATION

Serves `listAuditEvents` and the five notification operations: `listMyNotifications`, `countMyUnreadNotifications`, `markMyNotificationRead`, `getMyNotificationPreferences` and `updateMyNotificationPreferences` (AUD-001, NOTIF-001, NOTIF-003). The web gains a bell with the unread count in the header, Notifications (`/notifications`, the inbox and preferences) and Audit log (`/audit`).

1. **Audit reads (migration 00023).**
   - The contract's scope for `audit.view` is `all`. The application role therefore sees a company's events only with an all-branch use grant of `audit.view` (the IMP-064 reading of scope). This is a restrictive SELECT policy.
   - Before this, any signed-in user of the company could read the whole log through the application role.
   - Definer functions are unaffected.
   - Database tests 09, 12 and 14 read audit rows back as the owner, because their sessions hold no `audit.view`. Those tests check what is written, not who reads it. Test 53 now covers reading.
2. **Notifications (00023).**
   - The application role reads only the bound user's notifications and deliveries, and changes only `read_at`.
   - It never inserts or deletes them. Definer functions such as `app.notify_admins` write them.
   - Marking read is idempotent: the first read time stays. Another person's notification answers 404.
3. **Preferences (DEFAULT).**
   - The only notification types the system sends are the security types of migration 00009's catalogue. The approved design (r1, notifications module) makes security alerts mandatory.
   - So `getMyNotificationPreferences` lists each type for the in-app channel, enabled and mandatory.
   - No email preference is offered, because email delivery of notifications is not built (KL-90).
   - `updateMyNotificationPreferences` accepts changes that keep a preference on. Turning one off is a 422 `mandatory_notification`, and an unknown type is a 422.
   - Nothing can change, so nothing is stored or audited. `notification.preferences_updated` will be written once a preference can change.
   - The catalogue is readable by the application role (names and titles only).
4. **Web.**
   - **Bell:** on every page, it reads only the unread count.
   - **Inbox:** All/Unread filters, mark read and Open. Open marks the notification read and goes to its screen, where the server checks again.
   - **Preferences:** shown on and locked.
   - **Audit log:** filters by action, record type and a date range. Dates are business days in the company's time zone, sent as UTC instants with the end exclusive. It shows events newest first, with Show more, and each event's details in a dialog.
   - Not built: "Mark all read" (the contract has no such operation), audit export (KL-90) and the "Signed in now" tab.
5. **Demo.** Asha has three security notifications, one already read. The journeys' administrator and Asha hold `audit.view` for all branches.


## IMP-066 — S10 + S7: leave and the approvals inbox (2026-12-11); PROVISIONAL DEFAULT under the autonomy directive

Serves the 15 leave operations (settings, types, my balances, day count, my requests, apply, cancel, the team and HR request lists, one request, an employee's balances, adjustments) and the three approval operations (`listApprovalInbox`, `getApprovalRequest`, `decideApprovalStep`). The web gains Leave (`/leave`), Approvals (`/team/approvals`), Leave policy (`/hr/leave`) and a Leave tab on an employee's profile. Leave was blocked by BR-LVE-001, BR-LVE-002 and BR-APR-001. The owner's directive of 2026-12-11 asks for the whole product with recorded defaults, so these are **provisional defaults**, listed in `BUSINESS_RULE_DECISIONS.md` under "Provisional defaults under the autonomy directive". None is an approved rule.

1. **Permissions (DEFAULT, provisional names).**
   - `leave.view` (the role matrix row "Leave and WFH", read) and `leave.manage` (rows "Leave and WFH" and "Leave policy", manage).
   - Default role grants: `hr` uses both; `payroll` uses `leave.view`; `org_admin` may assign both. Existing system roles are backfilled.
   - Branch scope follows IMP-064: a grant covers employees in its branches (`app.bound_user_covers_employee`). Leave types and settings need an all-branch `leave.manage`.
   - Anyone signed in reads the leave types and their own leave. A reporting manager reads their direct reports' requests without a code.
2. **Approvals (DEFAULT, BR-APR-001 open).**
   - One step. `app.leave_approver` picks the reporting manager in today's position if their sign-in holds `approvals.decide`; otherwise the first active, all-branch `leave.manage` holder by user ID; never the employee. With nobody, applying answers 409 `no_approver`.
   - Request type `leave.request`. Deciding needs `approvals.decide`, or `leave.manage` for the fallback approver. Rejecting needs a comment. A second decision, or one on a withdrawn request, answers 409 `already_decided`; the updates are guarded on `status = 'pending'`, so concurrent decisions cannot both win.
   - Only the step's approver decides; nobody decides their own request (APR-006): the database refuses it as well (policies on `approval_requests`, `approval_steps` and `leave_requests`).
   - The decision settles the leave request (`leave.Settle`) in the same transaction. Cancelling a pending request withdraws its approval request.
3. **Leave rules (DEFAULT, BR-LVE-001 open).** Taken from the approved design where it states them (policy year January to December, no negative balances except leave without pay, HR adjustments with a reason, no encashment); the rest is the agent's default:
   - Types and days a year are company settings. A paid type needs its days; an unpaid type may have no limit. Codes never change; types are retired, not deleted.
   - Days count in halves. Weekly offs (settings, default Saturday and Sunday) and the employee's published holidays (company-wide, or their branch's calendar) are left out. A request may start at noon on its first day and end at noon on its last; a one-day request cannot do both.
   - A request stays within one calendar year. Its days are fixed when it is made; later changes to weekly offs or holidays do not recount it.
   - Balance = days a year + adjustments − approved − pending, for the year of the request's start. Applying checks it and overlapping requests under a per-employee advisory lock.
   - The employee cancels while pending, or once approved and before the start date. The database lets a request leave `pending` once, and an approved one only for `cancelled` (trigger `guard_leave_status`).
   - HR adjusts balances by whole or half days with a reason; never their own record; never below zero.
   - Not modelled: accrual, carry-forward, notice, certificates and attachments, compensatory off, statutory leave (BR-LVE-002), work from home, the team calendar (LVE-006). See KL-91.
4. **Audit.** `leave.settings_updated`, `leave.type_created`, `leave.type_updated`, `leave.requested`, `leave.cancelled`, `leave.balance_adjusted`, and the existing `approval.step_decided`.
5. **Notifications.** None. The notification catalogue holds security types only, and inventing a leave type is out of scope; people see decisions on Leave and in Approvals (KL-92).
6. **Web.** Leave: balances in the header card, My requests with status filters and Cancel, and Apply leave with a live day count, the holidays left out and the balance after (this year only). The design's drawer is a dialog here, as for other forms. Approvals: a Leave tab with the count, inline Approve, Reject with a required reason. Leave policy: leave types, weekly offs and requests in the holder's branches. Profile: a Leave tab with balances by year, adjustments and Adjust balance.
7. **Demo (illustrative).** Leave types CL 12, SL 12, EL 15 and unlimited LOP; Priya Venkatesh (ATS-000107) signs in and approves Asha's leave; Arjun, Meena and Farhan sign in as employees; five requests in each state and one adjustment. The journeys' administrator and Asha hold `leave.view`, `leave.manage` and `approvals.decide` for all branches.


## IMP-067 — S9: attendance, check-in and corrections (2026-12-11); PROVISIONAL DEFAULT under the autonomy directive

Serves nine attendance operations: today, check in or out, my month, an employee's month, my corrections, request a correction, cancel it, the corrections list, and one correction. The web gains Attendance (`/attendance`), Attendance corrections (`/hr/attendance`), an Attendance tab on an employee's profile, and an Attendance corrections tab in Approvals. Attendance was blocked by BR-ATT-001, BR-APR-001 and BR-DATA-001. Under the owner's directive of 2026-12-11 the parts below are **provisional defaults**, listed in `BUSINESS_RULE_DECISIONS.md`. The parts that need a rule stay blocked: geofence and location (ATT-002, BR-DATA-001), shifts, grace period, late marks and the half-day threshold (ATT-004, BR-ATT-001), devices (ATT-006), and work from home (ATT-007). None is an approved rule.

1. **Permissions (DEFAULT, provisional names).**
   - `attendance.view` (role matrix row "Attendance: own punches and corrections", V t and V a) and `attendance.manage` (row "Attendance rules"; reserved for the rules, and accepted for reads).
   - Default grants: `hr` uses both; `payroll` uses `attendance.view`; `org_admin` may assign both. Existing system roles are backfilled.
   - A reporting manager reads their direct reports' months and corrections without a code. Branch scope follows IMP-064.
2. **Punches (DEFAULT).**
   - Web only, with no location. The database stamps the time (now) and the company's date. The application role cannot set the time, date or source (column grants).
   - Within a company date, check-in and check-out alternate. The trigger refuses a repeat, and the API answers 409 `already_checked_in` or `not_checked_in` under a per-employee advisory lock.
   - Punches are never changed or deleted. A shift across midnight splits over two dates (KL-93).
3. **A day (facts only).**
   - Worked minutes add each check-in to the next check-out.
   - Kinds, in order: worked (punches or an approved correction), holiday, weekly off (leave settings), approved full-day leave, upcoming (today or later), no record.
   - No late, early, half-day or absent marks.
4. **Corrections (DEFAULT, BR-APR-001 open).**
   - A check-in and a check-out time in 15-minute steps (the design's drawer), check-out after check-in.
   - The day is today or up to 60 days back. The 60 days is a DEFAULT; the design names no limit.
   - One pending correction a day.
   - It goes to the same approver as leave (`app.leave_approver`); request type `attendance.correction`. Once approved, its times replace the day's punches for hours.
   - The employee cancels while pending. The database lets a correction leave `pending` once (`guard_correction_status`).
   - Deciding uses the approvals engine (`settleSubject` and `lockSubject` dispatch by type).
   - An approved correction is the day's record: its times set the day's hours, and punches made later on that day are listed but not counted (CL-S9-1 #2).
   - Any day from joining is correctable, including holidays, weekly offs and leave days, because people sometimes work on them. A correction approved on a leave day makes the day "worked" (CL-S9-1 #5).
   - The month shows approved leave to every reader of the punches, through `app.attendance_leave_days`, including holders of an attendance code without a leave code (CL-S9-1 #1).
5. **Audit.** `attendance.punched`, `attendance.correction_requested`, `attendance.correction_cancelled`, and the existing `approval.step_decided`. No notifications (KL-92).
6. **Web.**
   - Attendance: a Today card with Check in or Check out; the month's facts (days worked, on leave, no record, average day); a month calendar whose day buttons are named by their visible words (WCAG 2.5.3); the day's punches with Request correction; My corrections with Cancel.
   - HR: corrections by status, with Show more, and decisions made by the approver in Approvals.
   - Profile: the person's month, read-only.
   - Approvals: one tab per request type.
   - The profile's tab row now scrolls sideways on narrow screens (a sixth tab overflowed on mobile).
7. **Demo (illustrative).**
   - Three weeks of punches before today for Asha, Arjun, Meena and Farhan, skipping weekends and published holidays.
   - Asha has one working day without punches and a pending correction for it, which Priya decides.
   - Arjun's pending correction waits for Asha.
   - The journeys' administrator and Asha hold both attendance codes for all branches.

## IMP-068 — S12: timesheets (2026-12-12); PROVISIONAL DEFAULT under the autonomy directive

Serves ten timesheet operations: my weeks, my week, the projects I can log for a week, add, replace and delete an entry, copy last week, submit a week, the weeks list, and one week. The web gains Timesheets (`/timesheets`, with `?week=` as in the design's deep link), Timesheet weeks for HR (`/hr/timesheets`), and a Timesheets tab in Approvals. Timesheets were blocked by BR-TIM-001 and BR-APR-001 (conflicts X-09 and X-18). Under the owner's directive of 2026-12-11 the parts below are **provisional defaults**, listed in `BUSINESS_RULE_DECISIONS.md`. None is an approved rule. Still blocked: extra-hours approval, submission deadlines and reminders, reopening approved weeks (TIME-006, BR-TIM-001), and Done % (TIME-007).

1. **Permission (DEFAULT, provisional name).** `timesheets.view` (role matrix row "Timesheets", V a): `hr` uses it, `org_admin` may assign it; existing system roles are backfilled. Branch scope follows IMP-064. A reporting manager reads their direct reports' weeks without a code, and an approver reads the week they decide. Project managers do not see their projects' timesheets (X-18 open).
2. **Weeks and entries (DEFAULT).**
   - A week starts on Monday (the design's week strip). One week per employee and Monday; the row is created by the first entry.
   - An entry: a day of the week, a project, an optional Jira reference (plain text, stored in capitals, like `KRT-1051`; nothing is looked up, TIME-002), a title of 1 to 120 characters, and estimated and actual hours from 0 to 24 in quarter hours.
   - The project must be assigned to the employee on that day and not closed.
   - A day's actual hours are at most **12**: the design's sample limit (`timesheets.md`, `form-validation.md`), against the handbook's 8 hours unless a supervisor approves more (X-09). The limit is a constant in this provisional build, shown on screen as a provisional policy value.
   - The database enforces each of these rules (`app.guard_timesheet_entry`), and the API answers in words first.
3. **Copy last week (DEFAULT).** Only into an empty week that can be edited. Each entry keeps its weekday, project, Jira reference, title and estimate, with actual hours 0. Entries on projects not assigned on the new day are skipped.
4. **Submit and approve (DEFAULT, BR-APR-001 open).**
   - A week with at least one entry is submitted to the same approver as leave (`app.leave_approver`: the reporting manager if they can approve, else HR). Request type `timesheet.week`, one step.
   - While submitted it cannot change. Approved weeks are locked for good. A rejected (returned) week shows the reason and can be fixed and submitted again.
   - The approver is never the employee (the database refuses it).
   - Saving is per entry: each saved entry is the draft (the design's "draft autosave", TIME-003).
5. **Audit.** `timesheet.entry_added`, `timesheet.entry_updated`, `timesheet.entry_deleted`, `timesheet.week_copied`, `timesheet.week_submitted`, and the existing `approval.step_decided`. No notifications (KL-92).
6. **Web.**
   - Timesheets: week navigation, a seven-day strip with hours, entries by day with Edit, Delete and Add entry, Copy last week (empty week), Submit week with a confirmation showing each day's total and the days with zero hours, the returned reason, a week summary (actual, estimate, by project), a "Before you submit" checklist and recent weeks. On narrow screens only the selected day's entries show.
   - The entry dialog chooses a client first, then only that client's projects assigned on the chosen day.
   - HR: weeks by status (awaiting approval first), with Show more. Approvals: a Timesheets tab with the week's hours by day and its entries.
7. **Not built (KL-94).** Done %, deadlines and reminders, reopening, bulk approval, notifications, a team timesheet view for managers, project-manager views, exports and billing from timesheets.
8. **Demo (illustrative).** Weeks for Asha (approved last week, a draft this week), Arjun (approved two weeks ago, last week waiting for Asha) and Meena (last week returned by Asha with a reason).

## IMP-069 — S13: assets (2026-12-12); PROVISIONAL DEFAULT under the autonomy directive

Serves thirteen asset operations: my devices, acknowledge, my requests, ask IT, cancel; the inventory list, add, one device, edit, hand over and record a return; IT's request list and moving a request on. The web gains My assets (`/me/assets`, under My records), and Asset inventory (`/assets`, with a page per device) and Asset requests (`/assets/requests`) under a new Operations section, as in the design's it_admin sidebar. Assets were blocked by BR-AST-001 and BR-APR-001 (conflict X-27). Under the owner's directive of 2026-12-11 the parts below are **provisional defaults**, listed in `BUSINESS_RULE_DECISIONS.md`. None is an approved rule.

1. **Option A: custody only (DEFAULT, BR-AST-001 open).** The product records who holds which device, from when, in what condition, and how it came back. It never computes or deducts a recovery amount for loss or damage (AST-005 stays blocked).
2. **Permissions (DEFAULT, provisional names).** `assets.view` and `assets.manage` (role matrix row "Assets"): `it_admin` uses both, `hr` uses `assets.view`, `org_admin` may assign both; existing system roles are backfilled. Both work only for **all branches**: a branch-only grant is refused (403), because a device is not tied to a branch in this build. Anyone reads the devices they hold or held, without a code.
3. **Devices (DEFAULT).** A tag of 2 to 20 letters, digits and hyphens, stored in capitals and unique in the company; a type (laptop, desktop, monitor, phone, tablet, accessory, other); a name; and optional serial number, purchase date, value in rupees, vendor, warranty end (on or after purchase) and notes. Status: in stock, assigned, in repair, retired. Only a hand-over makes a device assigned and only a return ends it; IT changes the other statuses by editing.
4. **Hand-over and return (DEFAULT).**
   - Only an in-stock device is handed over, to a current employee, on a date from their joining date to today, with a condition (new, good, fair, damaged). Nobody hands a device to themselves.
   - The holder acknowledges receipt once; the database stamps the time. Nobody else can acknowledge, and a returned device cannot be acknowledged.
   - IT records the return: a date from the hand-over to today, a condition (good, fair, damaged, lost), an optional note, and the device's next status. A lost device is retired.
   - The database enforces each of these (`app.guard_asset_custody`). The actor checks apply to every signed-in user; a maintenance connection with no user (the demo seed) may write history.
5. **Requests to IT (DEFAULT, X-27).** An employee asks for a new item, or a repair, replacement or return of a device they hold now, with details and an urgency. They may cancel it while it is new. IT moves it forward: approved or rejected (a reason is required), then with the vendor, ready for pickup, closed. Nothing skips back. Nobody moves their own request. There is no manager, finance or budget step (removed in candidate r1, X-27), and a request never changes a device by itself.
6. **Audit.** `asset.created`, `asset.updated`, `asset.assigned`, `asset.returned`, `asset.acknowledged`, `asset_request.created`, `asset_request.cancelled`, `asset_request.advanced`. No notifications (KL-92).
7. **Not built (KL-95).** Recovery for loss or damage, an approval chain, transfers between people in one step (return, then hand over), licences and software, maintenance schedules, a vendor register, refresh cycles, an acknowledgement document or signature, bulk import, QR labels, depreciation, the help desk and the employee-profile assets tab.
8. **Demo (illustrative).** Nine devices: Asha's laptop (acknowledged), Arjun's laptop (not yet acknowledged) and monitor, Meena's MacBook, Farhan's phone, devices in stock, one in repair after Meena returned it damaged, and one retired. Four requests: Arjun's battery repair (new), Meena's USB-C hub (approved), Farhan's phone replacement (with the vendor) and Asha's second monitor (closed).

## IMP-070 — S14: reports (2026-12-12); PROVISIONAL DEFAULT under the autonomy directive

Serves five reports: headcount on a day, joiners and leavers with attrition, leave by type, attendance, and timesheet hours by project. The web gains Reports (`/reports`, under Insights). Under the owner's directive of 2026-12-11 the parts below are **provisional defaults**, listed in `BUSINESS_RULE_DECISIONS.md`. None is an approved rule.

1. **Permission (DEFAULT, provisional name).** `reports.view` (role matrix row "Reports", V X b for hr): `hr` uses it, `org_admin` may assign it; existing system roles are backfilled. Branch scope follows IMP-064.
2. **Access (DEFAULT).** `reports.view` opens the page. Every report also needs `employees.directory.view`, to group people by branch and department, and its module's read code: `leave.view`, `attendance.view`, or `timesheets.view` with `projects.master.view`. Each report runs as one query under the caller's binding, so the module tables' own row security applies; it is further limited to employees the `reports.view` grant covers. A viewer without a module's code does not see that report (the API answers 403). There is no new table and no privileged function.
3. **Counting (DEFAULT).**
   - Headcount on a day: people who joined on or before it and had not left before it. Status on a past day is not recorded, so there is no breakdown by status.
   - Joiners and leavers: joining dates and last days in the period, by month. Attrition = leavers ÷ ((opening + closing) ÷ 2) × 100, to two places, null when both are zero. This formula is a provisional choice; companies use several.
   - Leave: approved days, approved requests, waiting requests and people, for requests that **start** in the period. A request that spans the period's end counts whole.
   - Attendance: people who checked in, and person-days with a web check-in.
   - Timesheet hours: actual hours on days in the period, from approved weeks and from weeks waiting for approval, by client and project.
   - People are grouped and filtered by their position on the last day of the period (or their last one before it).
   - Periods are 1 to 366 days (RPT-004).
4. **Export (DEFAULT, RPT-004).** Each report's table downloads as CSV, built in the browser from what is on screen; text that looks like a spreadsheet formula is prefixed with an apostrophe. No server-side export, so no export audit or export rate limit yet.
5. **Not built (KL-96).** Payroll, finance, asset, help desk and governance reports; a manager's team scope (V X t) and a project manager's (V X p); saved and scheduled reports (RPT-002); Excel and PDF; charts beyond the bars in each table; drill-down to people.
6. **Demo.** The demo administrator (Asha) and the journeys' administrators hold `reports.view`; every report reads the demo data.

## IMP-071: dashboard with real data (2026-12-12); DEFAULT under the autonomy directive

The landing page after sign-in (01-01) shows cards from the modules already built. It is web only: no migration, no contract change, no permission and no business rule.

1. **Cards (DEFAULT).** Each card reads an endpoint its module already serves and that the signed-in user already holds:
   - a greeting, using the hour in the company's time zone, with the date and the person's designation, department and branch;
   - a leave balance tile (days available across the types that have an allowance);
   - a timesheet tile (this week's hours and status);
   - Today, with a Check in or Check out button and today's check-ins;
   - the next holiday;
   - recent leave requests and timesheet weeks;
   - leave balance by type;
   - current project assignments;
   - upcoming holidays;
   - recent notifications.
2. **Failure and access.** Each card loads on its own and shows its own error with Try again, so one failing endpoint leaves the others working. An account without an employee record sees only the greeting and notifications, and no call is made to the employee endpoints.
3. **Not built (KL-97).** Not built:
   - the design's week chart of hours by day, and last week by project;
   - the shift ring, the day timeline and the location badge (there are no shifts or geofences);
   - payroll and tax notifications;
   - the HR (03-01) and project manager (12-04) dashboards.

## IMP-072: people overview, the HR dashboard (2026-12-12); DEFAULT under the autonomy directive

People → People overview (`/hr`, design 03-01) is web only. It reads the report endpoints (IMP-070), the branch list and the viewer's own approvals inbox. There is no migration, no contract change and no new permission.

1. **Access (DEFAULT).** The page needs `reports.view` and `employees.directory.view`, as the headcount report does. The attendance card also needs `attendance.view`, the leave card `leave.view`, and "Waiting for you" `approvals.decide`. A card the viewer may not read is neither shown nor requested.
2. **Figures (DEFAULT, from the reports' provisional rules).**
   - Headcount today, and this month's joiners and leavers.
   - Attrition over the 365 days ending today.
   - Today's attendance rate: people with a web check-in today ÷ today's headcount. Leave, weekly offs and holidays are not subtracted, and there are no shifts.
   - Departments by people today.
   - Leave requests starting this month: approved days and requests waiting.
   - The viewer's own undecided inbox items by kind, from the first 50.
   - Branch statistics: people and today's check-ins.

   One branch filter narrows every report. The cards are remounted for each branch, so no figure shows under another branch's name while loading (CL-OV-1).
4. **Menu (DEFAULT).** People → People overview shows for `reports.view` together with `employees.directory.view`, as the page requires. The menu gained an all-of rule beside its any-of rule for this (CL-OV-1 #8).
5. **On leave today (DEFAULT, added later on 2026-12-12).** For readers of `leave.view`, a card counts the people on approved leave covering today and lists up to eight of them, with the leave type and dates.
   - It reads the existing `GET /leave/requests` (approved, today), which is limited to the viewer's leave access.
   - It counts people, not requests, and says "for all or part of the day", because half days count (CL-OV-2).
   - The leave list has no branch filter, so the card is not narrowed by the branch chosen on the page, and says so (KL-98).
3. **Not built (KL-98).** Not built:
   - open positions, work from home, on duty, late arrivals and early departures, and geofence flags;
   - leave escalations, bank-detail changes, document verification and exit clearance in the HR inbox;
   - recent employee activity, comparisons with last month, and attrition by branch.

## IMP-073: team leave for line managers (2026-12-12); DEFAULT under the autonomy directive

Team → Team leave (`/team/leave`) covers the design's "team leave calendar" (leave module) as two lists. It is web only and reads the existing `GET /leave/requests?team=true`, where row-level security limits the rows to the caller's direct reports and no permission is needed. There is no migration, no contract change and no new permission.

1. **Access (DEFAULT).** The page and its menu item follow Approvals: `approvals.decide` or `leave.manage`. The page also needs the viewer's own employee record, because direct reports belong to an employee.
2. **Lists (DEFAULT).** The page covers today and the next 59 days.
   - **"Away today":** approved leave covering today.
   - **"Coming up":** approved leave that starts later, plus pending requests, including those already under way. Their note says so (CL-TL-1).
   - **Left out:** rejected and cancelled requests.
   - **Order:** by start date, then end date, then name.
   - **Paging:** every page is read, up to 20. If the list stops before the end, the page says it is incomplete.
3. **Not built (KL-99).** A month grid, HR's view across teams, leave for a whole department, and work from home.

## IMP-074: signed-out screens in the frame of the 2026-12-12 design export (2026-12-12); DEFAULT under the 2026-12-12 rebuild directive

The owner's directive of 2026-12-12 makes the supplied design project the visual source of truth, and asks for the sign-in screen to be corrected first. The export is at `docs/reference/design-2026-12-12-project/`, unchanged. `DESIGN_2026-12-12_INVENTORY.md` records the archives, their hashes, how the export differs from the 2026-12-08 handoff, and the route map.

1. **Precedence (DEFAULT).** The export governs composition and look. Where it conflicts with an approved decision, the decision wins and the conflict is recorded here.
2. **Frame (DEFAULT).** `/sign-in`, `/forgot-password`, `/reset-password`, `/invitation` and the new `/activate` share the export's "v2" frame:
   - a drifting page background with line art;
   - a header with Help, one outlined link and a sliding theme switch;
   - the photo panel at every width, with glass chips, an eyebrow, a title and tags;
   - the glass stack holding the form panel, which has its own line art and an icon tile;
   - on sign-in only, the "New joiner?" card;
   - a line under the stack, and the footer.

   The styles are in `apps/web/app/(auth)/signed-out.css`, generated from the second style block of `Login.dc.html`. Class names keep the export's `v2-*` names under `.ac-so`, and variables map to the app's `--ac-*` tokens. A short hand-written section applies the same look to the app's existing form markup through `data-*` hooks. The look is scoped to `.ac-so`, so in-app uses of the same fields are unchanged.
3. **Conflicts resolved for the decision, not the export:**
   - **Left out (X-25):** the holiday cards, the Holidays link and dialog, and the branch chip, because they show company data before sign-in.
   - **Left out (X-12, AUTH-015):** the "Password / Single sign-on" tabs, because no single sign-on is offered.
   - **Kept:** "Email or employee ID", not "Work email", because both are accepted.
   - **Kept:** input borders use the approved `--ac-input` (3:1 contrast), not the export's lighter grey.
   - **Not claimed:** "sessions end after 12 hours of inactivity", because companies set their own timeout. The line reads "Encrypted sign-in · we never email your password".
   - **Reset copy:** says links expire after 1 hour (owner approval A11), not 30 minutes, and drops "from this device".
   - **Left out:** the Privacy and Acceptable use links, because those pages do not exist. Help and the footer use the export's support address.
4. **New joiners (DEFAULT).** Activation is the invitation link (16-03-c1, 7 days, owner approval A12). The export's five-step wizard (verify, password, details, bank and IDs, documents) needs onboarding self-service that is not built (KL-100). So:
   - "New joiner? Activate" leads to `/activate`, which explains the three real steps and links to sign in;
   - the join card's step chips name those three steps.
5. **Additions from the export:**
   - a Caps Lock warning on the sign-in password, in a polite live region;
   - the animated eye;
   - the submit button's gradient and chevron;
   - the shake on an invalid field.

   Reduced motion stops every loop and entrance, and shows drawn lines complete.
6. **Obsolete removed:** the turning card border in `globals.css` and the old signed-out theme toggle. The layout spec's screenshots now go to `evidence/signed-out-v2`; `s2w6` and `s2w9` keep the old frame as history.
7. **Layout check (DEFAULT).** The design bleeds its decorative art past the screen edge.
   - The off-screen check in `e2e/layout.ts` now skips elements inside a container marked both `data-bleed` and `aria-hidden="true"`.
   - A `data-bleed` container without `aria-hidden` is itself reported, so content cannot use the marker to hide.
   - Two containers carry it: the page background art and the form panel art.

## IMP-075: the in-app top bar and sidebar of the 2026-12-12 design export (2026-12-12); DEFAULT under the 2026-12-12 rebuild directive and the final design authority override

The design export's shell (`Main.dc.html`, the header at lines 946-1010 and the sidebar at 860-943) replaces the old 56px header. The owner's override of 2026-12-12 makes the export the final visual authority; functionality and security still come from the approved rules.

1. **Top bar (DEFAULT).** In design order: the sidebar toggle (Ctrl B), a divider, breadcrumbs with the design's icons, the search button (Ctrl K), one quick action, the theme switch (Ctrl Shift L), the bell and the avatar with the account menu. 60px high on the card colour, as the export draws it. Below 768px the search keeps only its icon; below 640px the crumbs keep only the page and the quick action only its icon. Hidden text keeps every name for assistive technology.
2. **Breadcrumbs (DEFAULT).** Built from the permission-filtered menu: the section, then the page (`People > Employees`). The dashboard and pages outside the menu sit under Home. A sub-page links back to its section's page. Sections are not links, because the app has no section pages.
3. **Search palette (DEFAULT).** The export's "Search and commands" dialog, as a combobox with a listbox:
   - pages come from the user's menu, so it never offers a page the sidebar hides;
   - people come from `GET /employees` (5 active people, 200 ms after typing stops, at least 2 characters), only for holders of `employees.directory.view`; others are never queried;
   - the actions are the theme and the sidebar;
   - a live region announces the count, or that nothing matches.

   **Conflict with the design (recorded):** the export's placeholder reads "Search people, requests, assets". No request or asset search exists, so the label says what is searched: "Search people, pages and actions", or "Search pages and actions" without directory access. The design's "Switch view" group is left out: there are no views to switch (BR-AUTH-002, permission union).
4. **Quick action (DEFAULT).** The export picks one by role (`QUICK`). Without role names, the app picks by codes: `employees.records.manage` with `employees.directory.view` gives **Add employee** (opens the dialog through `?new=1`); otherwise `approvals.decide` gives **Review approvals**; otherwise an employee record gives **Apply leave** (opens the dialog through `?apply=1`). The parameter is removed from the address once used, so a reload does not reopen the dialog. When the page is already open, the top bar sends an `acube:quick-action` event instead, because a link to the same page does not remount the screen (CL-SH-1 #1). "Apply leave" keeps the app's own term rather than the export's "Request leave".
5. **Account menu (DEFAULT).** Moved from the sidebar footer to the avatar, as the export draws it: My profile, Account & security, Notifications, the theme (Light, Dark, System) and Sign out, with the same honest failure message. The export's "My assets" item is in the sidebar already; its "Keyboard shortcuts" item opens the dialog the export draws (also Ctrl /), listing only shortcuts the app implements. The avatar takes the export's colour palette, hashed from the name. One colour, #4C81C7, gave white initials 3.98:1, so it is #3F72B5 (4.9:1). The green dot marks the signed-in user, as in the export.
6. **Sidebar footer (DEFAULT).** The export's footer switches branch and "viewing as" role. A user belongs to one company (BR-AUTH-002), and the menu is the union of their grants, so nothing can be switched: the footer is a plain card naming the company, in the export's gradient tile.
7. **Bell (DEFAULT).** The count badge becomes the export's dot; the count stays in the link's name.
8. **Sidebar look.** The logo's line art and dot grid, the corner glow, 11px group labels and 38px rows come from the export (`components/shell/shell.css`, keyframes prefixed `acsh-`, still under reduced motion).
9. **Tests changed with the design.** The journeys that signed out through the sidebar now open the avatar menu; the sheet no longer has to be opened first on phones. No assertion was weakened.

## IMP-076: the dashboard in the 2026-12-12 design export (2026-12-12); DEFAULT under the final design authority override

The dashboard's body follows `Main.dc.html` (lines 1040-1140 and the `.dhero`, `.dtile`, `.dhol`, `.datt` and `.dpill` rules), ported to `features/dashboard/dashboard.css` under `.ac-dash` with `acd-` keyframes and reduced motion.

1. **Hero.** The export's card with its corner glow and outlined cubes, the 60px avatar with the user's initials and the green dot of the signed-in user, the date in full ("Saturday, 12 December 2026"), the 26px greeting, and the two glass tiles (leave in blue, timesheet in amber). The cubes are marked `data-bleed` with `aria-hidden` (IMP-074 item 7): the card clips them.
2. **Next holiday.** One link to Holidays, as in the export: the date tile with its green top edge, the "Next holiday" eyebrow and countdown chip, the name and day, and "After that" with the following holiday, or "<next year> list · Not published yet" when there is none. Below 760px "After that" is hidden, as in the export. The export's "all branches · long weekend" line is not drawn: the holiday list does not say either.
3. **This week (new).** The export's card, from `GET /me/timesheets/{weekStart}` for this week and last: actual hours per day, Monday to Sunday, today in the lighter bar, days to come dashed; bar heights are a share of the longest day, a display scale and not a target ("No daily minimum is assumed", as the export says); the week's total; and last week by project as a stacked bar and a list, largest first, with the week's status. The chart is one image with a spoken summary ("Monday 8, ... Saturday 0 so far, Sunday not yet").
4. **Today.** The export's status pill (a pulsing dot while checked in), the facts the app can state (first check-in, time worked from the day's punches, last check-out), the 40px button and the Attendance history button. **Not drawn (KL-97):** the ring "of 9h shift", the shift timeline, "on time" and the location with its geofence chip, because shifts, grace periods and geofences are not decided (BR-ATT-001, BR-DATA-001).
5. **Layout.** The export's rows: hero and holiday beside Today; This week beside Leave balance; then Requests across; then projects, upcoming holidays and notifications.

## IMP-077: the payroll statutory engine (2026-12-12); PROVISIONAL under the owner's payroll decision

Owner decision of 2026-12-12 (BUSINESS_RULE_DECISIONS approval log, "Payroll unblocked (provisional)") overrides PAY-001's "payroll stays blocked". Every statutory value is a provisional default with its source; no compliance is claimed. Values and sources: `PAYROLL_STATUTORY_SOURCES.md`.

1. **A pure package**, `apps/api/internal/payroll/statutory`, with no database or HTTP. It computes PF, EPS, EDLI and the admin charge; ESI coverage, period and contributions; professional tax (monthly for MH, KA, TS; half-yearly for Chennai); Labour Welfare Fund by wage month; gratuity; statutory bonus; the Code on Wages 50% test; annual income tax under both regimes, with rebate, marginal relief, surcharge relief and cess; monthly TDS; and the HRA exemption.
2. **Versioned rules.** Each rule is a version with an effective date, a source and a tag (P, S, K, C; C carries the alternative reading). The version in force on the wage date is used, and every result returns the version it used, so a payslip can name its source. A date before any version, or a state with no configured rule, is refused. It never silently computes zero.
3. **Money** is integer paise inside the engine. The database and API keep `numeric(12,2)` and decimal strings, as elsewhere.
4. **Provisional computation choices** (tag K; for the owner to confirm):
   - PF parts are rounded half up to the rupee, and employer EPF is 12% less EPS. This gives EPS ₹2,083 at the ₹25,000 ceiling, as the sources report.
   - ESI is rounded up to the next rupee.
   - Income tax is rounded to the rupee, not to ten rupees.
   - Monthly TDS spreads the tax still due over the months left, and deducts nothing once it is covered.
   - Gratuity counts a part year above six months as a year.
   - Bonus refuses a rate outside 8.33% to 20%.
   - Professional tax in Tamil Nadu outside Chennai is not configured, so it is refused.
5. **Not decided, so not built in the engine:** payable days, LOP and proration, arrears, and salary structures and their components (BR-PAY-002 and BR-PAY-003 remain open). The run layer will make these configurable defaults and record them in a later IMP entry.

## IMP-078: payroll setup (2026-12-12); PROVISIONAL under the owner's payroll decision

Settings, salary components, salary structures with a CTC preview, and employees' salary revisions (PAY-003, PAY-004, PAY-007). Migration 00029, `apps/api/internal/payroll`, `openapi/src/paths/payroll.yaml`. Payroll runs, payslips, filings and reports are not built yet (they stay listed in `x-acube-reserved-modules`).

1. **Permission codes**, mapped onto the role matrix:
   - `payroll.settings.manage`: the payroll role ("Payroll settings", V E a).
   - `payroll.salary.manage`: HR and payroll ("Salary structures", HR V E a; payroll V C E A a).
   - `payroll.salary.view`: the finance viewer ("Salary structures" V; "Salary data in reports" V a).
   - All three are all-branch only, and org admin may assign them.
   - An employee reads their own salary revisions and the name of the structure on them, but not the structure's lines.
2. **The three codes are sensitive. This extends an approved list; recorded for the owner's review.**
   - The approved list of sensitive permissions (ROLE_PERMISSION_MATRIX section 4, approved 2026-12-07) predates payroll, which was blocked then. Salary data is sensitive (RPT-003, SEC-005), so the codes are marked sensitive.
   - Consequence: granting the payroll or finance-viewer role, or HR as before, now needs a second admin's approval.
   - This is the stricter reading. The approved matrix text is unchanged.
   - `db/scripts/check-permission-codes.mjs` and `db/tests/25_tenant_creation.sql` now name the payroll role and codes, citing this entry.
3. **Salary revisions are insert-only.** The database grants no UPDATE or DELETE on revisions or their lines. A revision gives a reason, starts on or after the joining date, and there is one per date. Nobody records their own salary: the database policy and the API's 403 both refuse it.
4. **Reading another person's salary is audited** (`employee_salary.viewed`). Salary amounts are never logged; the integration test checks the logs.
5. **The CTC split** (`structure.Split`):
   - The monthly CTC is the annual figure over 12, half up to the paisa.
   - Fixed and percent-of-CTC lines are worked out first, then percent-of-basic lines (from the BASIC line). Each is rounded half up to the rupee.
   - The single balance line takes the rest, so the lines add up exactly.
   - A structure without a balance line must add up exactly.
   - **Provisional (BR-PAY-002 open):** the CTC is the sum of earnings; employer PF and ESI will be shown beside it by the run, not carved out of it.
6. **Settings defaults (BR-PAY-003 open):** pay day 1; payable days by the calendar month, with fixed 26 or 30 as options; PF and ESI off until the company turns them on; professional tax and LWF only for the schemes the statutory engine has rules for (MH, KA, TS, Chennai; LWF MH, KA, TS, TN); default tax regime new.
7. **Contract guards.** `payroll`, `salary` and `salary-structures` left the reserved path segments in `check-contract.mjs`. The pinned catalogue counts (db tests 10, 16 and 25; `access_integration_test.go`) were raised by the three codes and seven audit actions. No assertion was removed or loosened beyond the new codes.

## IMP-079: monthly payroll runs (2026-12-12); PROVISIONAL under the owner's payroll decision

The monthly run of PAY-005 and WF-19: open a month, record its inputs, compute, review, approve (which locks the month) and mark it paid. Migration 00030, `apps/api/internal/payroll/payrun` (the computation), `apps/api/internal/payroll/runs.go`, 15 operations under `/payroll/runs`. Still to come: payslips for employees (PAY-008), bank advice and journal exports (PAY-011), filings and reports, and the run screens.

1. **Permission codes**, from the matrix row "Payroll runs" (payroll V C E A X a; finance V X a):
   - `payroll.runs.view`: payroll and the finance viewer.
   - `payroll.runs.manage`: payroll. Covers opening a run, recording inputs, computing it and marking it paid.
   - `payroll.runs.approve`: payroll.
   - All are all-branch only and sensitive (X-34, kept by the owner on 2026-12-12). Org admin may assign them.
2. **Approval is maker-checker (X-35).** PAY-005 says "finance sign-off", but the matrix gives finance no approval right. The secure default:
   - The approve code sits with payroll.
   - The person who approves is never the one who last computed the run. A database CHECK and the API's 403 `maker_checker` both enforce this.
   - Org admin can assign the approve code to anyone, so a finance approver needs only an assignment.
   - Unlocking an approved run is not offered.
3. **The database enforces the lifecycle.**
   - The states run draft, computed, approved, then disbursed.
   - Any change to an input or a line sends a computed run back to draft.
   - Nothing in an approved run changes, except marking it disbursed.
   - Approval needs computed lines and no blocking problem.
   - The trigger stamps who acted and when; the application cannot write those columns.
4. **Inputs.**
   - **One-time pay** is an earning or a deduction on an active component. It is not prorated.
   - **Loss-of-pay days** are entered in half days, at most the days employed. They are entered by hand until attendance feeds them (KL-101).
   - **A hold** is computed and taxed as usual, but not paid.
   - Nobody records inputs for themselves (database policy and 403 `own_pay`).
5. **Computation (provisional; `payrun.go` and PAYROLL_STATUTORY_SOURCES.md section 9).**
   - **Who is included:** everyone employed on some day of the month, paid on the salary revision in force on their last day employed in it.
   - **Paid days:** the period's days (calendar, 26 or 30), less the calendar days not employed and the loss-of-pay days.
   - **Salary components:** each is prorated and rounded to the rupee, half up.
   - **PF wages:** the Code on Wages test.
   - **ESI:** coverage is judged on the full monthly salary.
   - **Professional tax:** half-yearly schemes are charged in September and March, on the half-year's income.
   - **TDS:** projects the tax year from the year to date of approved runs and spreads what is still due.
   - **No salary on record:** the employee gets a line with `no_salary` and is left out of the totals, so they are not silently dropped.
6. **What blocks approval:**
   - no primary bank account, unless the salary is held;
   - deductions above pay.
   - The bank check uses a definer function that says only whether an account exists (`app.payroll_employees_with_bank`).
7. **Reading data.**
   - Run managers read the settings, components and salaries the computation needs; migration 00030 extends those read policies. They write none of them.
   - Reading the lines is audited (`payroll_run.viewed`), and amounts are never logged.
   - An employee reads their own line and its items only once the run is disbursed. The API for that comes with payslips.
8. **Contract and catalogue.**
   - The pinned catalogue tests were raised by three codes, six audit actions and four functions: db tests 10, 16, 25 and 58, `access_integration_test.go`, and `check-permission-codes.mjs`.
   - No assertion was loosened.
   - The generated client renamed the `ComponentKind` constants, and `payroll.go` was updated to match.

## IMP-080: employees' payslips (2026-12-12); PROVISIONAL under the owner's payroll decision

`GET /me/payslips` and `GET /me/payslips/{lineId}` (PAY-008), in `apps/api/internal/payroll/payslips.go`.

1. **What an employee sees.** Their own line in every run marked paid, newest first. That is the days paid, every earning and deduction, TDS, the projected taxable salary it was worked out on, and the employer's contributions.
2. **Before payment, nothing shows.**
   - A run that is not yet marked paid shows nothing.
   - Another person's payslip is 404, even for payroll staff calling the /me endpoints.
   - The database policy (00030) and the query's own employee filter both enforce this.
3. **A held salary still shows**, marked held. It was computed and taxed.
4. **No PDF yet.** The design protects the PDF with the PAN as its password. That needs the privacy review of NFP-06 and a PAN field. The web view can be printed instead (KL-101).
5. `payslips` left the reserved path segments in `check-contract.mjs`.

## IMP-081: payroll screens (2026-12-12); PROVISIONAL under the owner's payroll decision

The payroll run screens and the employee's payroll page, against `Payroll.dc.html` and `Payslips.dc.html`. Code is in `apps/web/features/payroll`. The routes are `/payroll`, `/payroll/runs/[runId]`, `/me/payroll` and `/me/payroll/[lineId]`.

1. **Menu.**
   - A Payroll section with "Payroll runs", for any of the three run codes.
   - Under My records, "Payroll" for everyone. Accounts without an employee record see an explanation, not an error.
   - `/payroll` and `/me/payroll` left the reserved-route test, because the owner unblocked payroll.
2. **The run page** follows the export: a header with the month's lock chip, metadata and actions, the six steps, four totals, and the tabs Review, Employees, This month's changes and Statutory.
3. **Only real operations are drawn.**
   - Shown: Compute (or Compute again), Approve and lock, and Mark paid.
   - Not drawn: Register, Off-cycle, Journal and Bank advice, because they are not built (KL-101). There is no dead button.
   - Approve is disabled, with the reason shown, for whoever computed the run (X-35) and while problems remain. The API refuses either way.
4. **This month's changes.**
   - One-time pay, loss of pay and holds replace the export's Variable pay, Arrears, On hold and Variance tabs. Arrears and variance are not computed (KL-101).
   - Employees are chosen from the run's computed lines, so no directory permission is needed. A run is computed once before its changes are recorded.
5. **Statutory due dates** are shown as the provisional defaults they are.
6. **The employee's payroll page** shows:
   - the latest net pay and its pay date (or "on hold");
   - take-home, deductions and gross;
   - TDS deducted in the tax year;
   - a net pay trend for the tax year;
   - every payslip.

   The page adds up TDS from amounts the API already computed, in paise, for display only. A payslip prints with the browser. There is no PDF (KL-101).

## IMP-082: payroll setup screens and payroll's employee list (2026-12-12); PROVISIONAL under the owner's payroll decision

Payroll settings and salary structures, against `PayrollSettings.dc.html` and `Salary.dc.html`. The API part is commit f3321b0; the screens are in `apps/web/features/payroll/settings.tsx` and `salary.tsx`, at `/payroll/settings` and `/payroll/salary`.

1. **`GET /payroll/employees`.** The matrix gives payroll "Employee records V b (payroll fields)". Rather than granting `employees.records.view`, a narrow endpoint returns only what payroll needs: code, name, status, branch, joining and exit dates, and the salary in force today (or the earliest future one) with its structure. It needs the salary view or salary manage code with all-branch scope. Settings alone are not enough: the `employee_salaries` policy admits salary and run codes only, so a settings-only list would wrongly show everyone without a salary (review finding SR-082-1). Each read is audited as `employee_salary.viewed` on `payroll_employees`; amounts never reach the logs. Monthly CTC is derived from the structure, as the revision endpoints do.
2. **Settings.** Pay schedule (payable days basis, pay day), statutory switches (EPF, ESI, professional tax and LWF state) and the default tax regime, saved with PUT. Until saved, a notice says the values are provisional defaults. Only `payroll.settings.manage` sees the form; salary viewers see the components read-only.
3. **Components.** List, add (code, kind and PF wage class fixed once added; a deduction's wage class is always none) and edit (name, taxable, active).
4. **Structures.** A list and the selected structure's rules in words, a CTC preview from the API, and add or edit with lines (fixed, % of CTC, % of Basic, balance). Only active earnings can be chosen. The API's refusals (name taken, one balance, BASIC needed) are shown in words.
5. **Employees' salaries.** Payroll's employee list with the salary in force, each employee's revision history, and recording a revision (structure, annual CTC, date, reason). Only active structures are offered; the date defaults to the joining date for a first salary. A 403 explains that nobody records their own salary (X-35 pattern; the API refuses).
6. **Not drawn, because not built:** statutory registrations, payslip templates, the pay date's non-working-day rule, positions a structure applies to, per-employee overrides, and CFO approval of out-of-range changes (BR-PAY-002 and BR-APR-001 open; KL-101).
7. **Sidebar.** With Salary structures at `/payroll/salary`, Payroll runs at `/payroll` was also highlighted. The sidebar now marks only the longest matching link, as the breadcrumb does.

## IMP-083: cross-tenant checks for every module (SEC-001), 2026-12-12

The baseline found no cross-tenant tests for assets, timesheets, reports, leave or attendance. `apps/api/internal/isolation` now holds one test across the modules built since the early per-module tests. A tenant B user holding every module's codes for all branches asks for tenant A's records by id: assets (read, replace, assign, return), asset requests (advance), leave types and requests, leave balances and adjustments, attendance corrections and days, timesheet weeks, clients, projects and assignments, payroll runs (read, lines, inputs, compute, approve, hold), and salaries. Every call answers 404. Eleven lists never contain a tenant A record. The headcount report names no tenant A person. No tenant A record changes. Tenant A's records are inserted as the database owner, so the test does not depend on other modules' set-up.

Findings: no leak. One ordering note, not a leak: asset assign and return validate the body before looking up the asset, so a malformed body gets 422 for any id. That says nothing about whether the id exists.

## IMP-084: the breakpoint run at 768 and 1280 px (NFR-002), 2026-12-12

NFR-002 names 390, 768 and 1280+ px. The everyday Playwright run covers 1440, 834 and 390 px in light and dark. `apps/web/playwright.breakpoints.config.ts` reuses that configuration and runs every mock journey at 768 px (touch) and 1280 px, light and dark: `pnpm exec playwright test -c playwright.breakpoints.config.ts`. It is a separate run, so the everyday gate does not grow by two thirds. Its screenshots (`w768-*`, `w1280-*`) are reviewed but kept out of git (`.gitignore`), so the evidence folders do not double.

Result: 258 passed and 6 skipped (the tests that only apply at other widths). Each journey's checks ran: no horizontal page overflow, no axe violations, no console errors. A by-eye review of the payroll review, timesheet, employee directory and salary screenshots found no layout fault; wide tables scroll inside their own region, as designed.

## IMP-085: system pages, 403, 404 and 500 (ADM-003), 2026-12-12

The design's SystemPages.dc.html shows each state on one stage: a glow in the state's tone, an icon tile with the status code, a kicker, a title, plain words, the ways out and a foot line. `components/app/system-state.tsx` draws it.

1. **403.** `NoAccess`, used by every page a person may not open, now draws the stage: "No access", "You don't have access to …", who can help, and "Go to your dashboard". It keeps `role="alert"` and its title words, so the existing tests still hold.
2. **404.** A signed-in user's unknown URL renders inside the shell (`app/(app)/[...missing]/page.tsx` calls `notFound()`; `app/(app)/not-found.tsx`), with HTTP 404, the requested path and the search hint. A signed-out visitor goes to sign-in first, as for every signed-in page, so the answer does not say which pages exist. Without a session cookie no API call is made. `app/not-found.tsx` covers the rest.
3. **500.** `app/(app)/error.tsx` keeps the shell; `app/error.tsx` covers the signed-out pages; `app/global-error.tsx` brings its own document. They show only the error's digest as the error ID, never its message, and offer Try again (`retry`) and the dashboard.
4. **Left out, not faked:**
   - The design's "Request access", "Report a broken link" and "Contact support" open the help desk, which is not built.
   - Its "Our team has been alerted automatically" and "Your data is safe" claim more than the app does. The words say to tell the administrator and give the error ID.
   - 503 maintenance and offline wait for a maintenance mode and offline saving, which do not exist. 401 is the existing redirect to sign-in. The expired-link and locked states are already in the sign-in and activation pages.
5. **Dark theme.** The code badge's white text failed contrast on the dark theme's lighter tones; it now uses the card colour (white in light, dark in dark). This is an accessibility correction to the design (IMP-074 rule).

Review: Codex could not run (CLAUDE_ENV_FILE set-up too long for the Windows shell). The fallback Claude review found nothing high. Fixed: the overclaiming copy (test first) and a stale comment. Checked, no change: unknown URLs make no API call without a session cookie. Kept: `role="alert"` on the 403, as before.

## IMP-086: the payroll journey against the real API, 2026-12-13

The baseline had no real-API payroll journey: the browser seed held no payroll people (KL-101). `seedBrowserPayroll` adds, in each fixture company:
- Pooja Payroll (`pay@`), with settings, salary and run management but no approve code and no employee record;
- Charan Checker (`chk@`), with run view and approve;
- Kavin K (`kavin@`), an employee with the Employee role and a primary bank account. The account number is fictional and its ciphertext a placeholder, as in the Go run tests; payroll only needs a primary account to exist.

`e2e/real-api/payroll.spec.ts` drives everything else through the pages:
1. Settings with EPF on, then Basic (PF wages) and a special allowance.
2. A structure (Basic 50% of CTC, the rest as the allowance) and Kavin's ₹12,00,000 salary, so his ₹50,000 Basic is above the PF wage ceiling.
3. This month's run, opened and computed.
4. Approval by the checker, then marking it paid.
5. Kavin's payslip: ₹1,00,000 gross, ₹3,000 employee PF (12% of the ₹25,000 ceiling, not of Basic) and ₹2,083 EPS. TDS is not asserted, because it depends on the run month.

The first expected PF figure (₹1,800) used the old ₹15,000 ceiling. The engine applied the documented provisional ₹25,000 ceiling (PAYROLL_STATUTORY_SOURCES.md §2), so the test was corrected, not the engine. The figures remain provisional; no compliance is claimed.

`TestSeedDemo` now counts fifteen people in the directory (Kavin added).

Review: Codex could not run (the CLAUDE_ENV_FILE set-up is too long for the Windows shell). The fallback Claude review approved with six low findings. Fixed:
- At ₹25,000 Basic the PF line could not show the ceiling applied, so the salary is now ₹12,00,000.
- Exact label matching.
- Two comments now claim only what the test shows.

Noted, no change: the mobile project uses the same table roles and passes; the totals check confirms gross only, and the payslip checks the rest.

## IMP-087: the salary register, 2026-12-13

PAY-010 asks for payroll reports that match the run's totals. The salary register comes first, because the run page's design already has a Register action. The other reports (structure, tax declarations summary, year to date, gratuity liability) wait: declarations are not built, and gratuity needs BR-GRT-001.

1. **API.** `GET /payroll/runs/{runId}/register` returns the run and every line in full: days, items, the employee's deductions, net pay, the hold, and the employer's six contributions. It is the same shape as one line's detail, so no new computation exists.
   - It needs `payroll.runs.view`, like a single line. Tenant isolation comes from RLS. An unknown run, or another company's, is a 404.
   - It is ready only once the run is approved or paid (409 `not_approved`). Before that the figures can still change, and the run page already shows them.
   - Employees left out for want of a salary (`no_salary`) are not listed, because they are not paid and the run's totals do not count them. So the register's lines are the run's lines.
2. **Audit.** Reading everyone's pay at once is audited as `payroll_run.register_viewed`, not as a plain run view (migration 00031). The contract marks the operation sensitive.
3. **CSV.** The Register button appears on approved and paid runs and downloads `payroll-register-YYYY-MM.csv`.
   - It has a column per earning, in the order the earnings first appear, then the employee's deductions, net pay, a Held column and the employer's contributions.
   - The total row adds each column in whole paise. If gross, deductions, net, employer contributions or the head count differ from the run's totals, no file is saved and the page says so. A wrong register is never produced.
   - Cells go through the reports' `csvField`, so a name that looks like a formula is defused.
4. **Design.** The export's Register is a link to a payroll reports page. Here it is a download button in the run header, because a reports page for payroll does not exist yet. The look matches the design's ghost button with a download icon. Its accessible name says it is a CSV download.
5. **Each line must add up too.** Before the totals, every line is checked: its earnings make its gross, and its deductions and net make it too. An earning that appears twice on a line is added into its one column. A saved file is announced ("Register saved as …").

Review (Claude fallback reviewer; Codex is still blocked by the CLAUDE_ENV_FILE start-up): approved with no blocking finding.
- **Lines and totals.** It said no test builds an employee with no salary. That is wrong: `TestPayrollRegister` adds Nila, who has no salary, and asserts she is absent and that the count and sums equal the run's totals.
- **Per-line reconciliation.** Accepted and added, test first (point 5). The Go test now also gives Asha one-time pay and a day and a half of loss of pay, and asserts both per-line sums on the real engine.
- **Success notice.** Accepted.
- **One item query per line.** Recorded, not changed. At the intended company size this is a few hundred queries in one audited read. One batched query is the fix if a company outgrows it.
- **View, manage or approve may read.** Recorded. `needRunRead` is the same check every run read uses, and a single line already shows the same figures. The register's own audit action and the sensitive flag set it apart.

## IMP-088: the bank advice, built and parked, 2026-12-13

PAY-011 asks for a bank advice and an accounting journal after approval. A failed export must say nothing was exported and offer retry, and a retried export must never produce a duplicate payment file.

The bank advice was built test-first:
- **Payments:** every line's net pay, except held salaries, into the employee's primary account.
- **Who:** a run manager whose `employees.bank.view` covers everyone paid. The bank-account policies (00020) enforce that coverage. Otherwise the answer is 403 `bank_scope` and nothing is exported.
- **Retries:** the first export records the batch (migration 00032: one advice per run, append-only payments written only in the advice's own transaction). A retry returns the same reference, accounts and amounts, even after an account changes.
- **Audit:** every export is audited.
- **Evidence:** the Go test, three mutants each caught by it, and `db/tests/60`, which failed before 00032.

The contract check then refused it, correctly. The approved API conventions make `accountNumber` write-only, and bank accounts return only the last four digits (docs/api/README.md §2). Revealing masked identifiers is listed as waiting on BR-DATA-001. A bank file cannot work without full numbers. So the export would change an approved security rule, which this work may not do on its own authority.

Decision: the work is kept on the local branch `parked/pay-011-bank-advice` (commit 5d72bd5), not merged into this branch. The rule and its check are unchanged. The question is Q-28, with a recommended answer:
- allow full numbers in this one export, under the controls above;
- keep `employees.bank.view` out of the default `payroll` role.

When the owner decides, the branch needs only its contract check reconciled (an approved exception to the writeOnly rule, and `amount` renamed so the billing rule does not apply).

The accounting journal of PAY-011 does not depend on this and is the next unit.

## IMP-089: the payroll journal, 2026-12-13

The other half of PAY-011. The export's Journal produces a Tally file, and mentions Zoho Books and CSV. Tally and Zoho Books are integrations that wait on BR-INT-001, so this builds the generic CSV.

1. **Source.** The journal is made in the browser from the salary register (IMP-087). That read is already audited and needs `payroll.runs.view`, the permission the matrix gives finance for journals. No new API and no new data. The browser refuses to make a journal from a register that does not add up, using the same checks as the register.
2. **The entry.** One voucher (`PAYROLL-YYYY-MM`), dated on the pay date.
   - Debits: each earning across all employees, then the employer's contributions (EPF and EPS together, EDLI, PF administration, ESI, LWF).
   - Credits: net pay owed, with held salaries on their own line; provident fund payable (the employee's EPF and every employer PF part, all paid to the EPFO); ESI payable; professional tax; TDS; LWF; other deductions.
   - Debits equal credits because each line's deductions are its statutory parts plus other deductions. The entry is checked before saving, and a zero line is left out.
3. **Ledger names are provisional defaults**, not configurable yet (KL-101). An accountant maps them to the company's chart of accounts on import. No accounting rule is claimed beyond double entry.
4. **Failure and retry.** A failed export says "Nothing was exported" and the button stays, so a retry is one click. Making a journal twice produces the same file; it creates no payment, so a retry cannot duplicate one.
5. **Design.** As with Register, the button appears only once the run is approved, instead of being drawn disabled with a tooltip. That avoids a disabled control whose reason is only in a title.

Review (Claude fallback reviewer; Codex is still blocked): no significant defect.
- It confirmed the entry always balances. The API derives other deductions as total deductions less the statutory parts, so a line's parts always make its deductions.
- **Accepted, test first:** the failure message now fits the journal ("Nothing was exported…"), not the register. A test now covers the balance check alone, with a register whose parts do not make its deductions.
- **Recorded, not changed:**
  - The voucher is dated on the pay date, while accrual books may want the month's last day. This is part of the provisional defaults.
  - An earning's ledger name comes from its first line, if a component were renamed mid-run.
  - The journal reuses the register's checks by building the register.

## IMP-088 resumed: the bank advice under owner decision Q-28, 2026-12-13

The owner answered Q-28 with "for decisions go with defaults please", accepting both recommendations (recorded in BUSINESS_RULE_DECISIONS.md):
- The bank advice may carry full account numbers under its controls.
- The default `payroll` role does not gain `employees.bank.view`.

The parked commit was brought onto this branch. The reconciliation:

1. **Contract check.** `check-contract.mjs` keeps WRITE_ONLY and adds `REVEALS`, which names each approved exception by operation and field. It holds one entry, `exportPayrollBankAdvice` and `accountNumber`, and cites Q-28. Any other operation that returns `accountNumber` still fails, as the bad fixture shows. docs/api/README.md §2 records the exception. The payment's amount is named `netPay`, so the billing rule does not apply.
2. **Web.** Run managers get a Bank advice button on approved and paid runs. It downloads `payroll-bank-advice-YYYY-MM.csv`: batch reference, payment date, employee code, beneficiary name, full account number, IFSC, amount, narration.
   - A success says how many payments, the total and the batch reference.
   - A failure says the design's "Bank advice wasn't generated. Nothing was exported and no file was sent to the bank.", with the reason. The button stays for a retry, which repeats the same batch.
   - The browser refuses a batch whose payments do not make its count and total.
3. **Design differences.**
   - The export makes an .xlsx file in a bank layout. This makes CSV: no spreadsheet library may be added, and the bank's own format waits on BR-INT-001.
   - A spreadsheet program may drop an account number's leading zeros when it opens the CSV. The bank's upload reads the file itself, so the numbers are intact.
4. **Seed and journey.**
   - The browser seed now seals Kavin's fictional account number as the API does.
   - It gives Pooja Payroll `employees.bank.view` per person, as Q-28 prescribes.
   - The real-API journey downloads the advice twice and requires the two files to be identical.

Security review (Claude fallback security reviewer; Codex is still blocked): nothing significant. It confirmed:
- no path to full numbers outside the Q-28 controls, whether on first export, on retry, across companies or for a branch-limited viewer;
- the first-export race is serialized by the run lock;
- the `created_at = now()` insert guard is sound;
- audit events are written only for successful exports;
- `Cache-Control: no-store` is set;
- the REVEALS exception is narrow, and the CSV is safe.

Findings:
- **Accepted, test first:** nothing in the database tied a payment's account to its employee. `db/tests/60` now pays Asha's account to someone else; that test failed, then passed once a composite key on `employee_bank_accounts (tenant_id, id, employee_id)` backed the payment's foreign key (migration 00032, still unreleased).
- **Recorded:**
  - Releasing held pay into a later bank file is not built (KL-101). Held pay is never in a run's advice.
  - A retry shows the employee code and name as they are now. The account and amount are fixed, so the payment is the same.
  - A refused export leaves no audit event, because the transaction rolls back. This is the same as every other refused operation.
  - Opening the CSV in a spreadsheet can drop leading zeros. Upload the file to the bank unopened.


## IMP-090: releasing a held salary after approval, 2026-12-13

Closes one of the payroll gaps in KL-101 (PAY-005). The rules are provisional defaults under the owner's "for decisions go with defaults please", recorded in BUSINESS_RULE_DECISIONS.md ("Held salary release").

1. **Who releases.** A `payroll.runs.approve` holder, with a reason (3 to 300 characters). Paying out what approval held back is an approval act. Refused for:
   - the releaser's own salary (403 `own_pay`);
   - whoever computed the run (403 `maker_checker`), as for approval;
   - an open run (409 `not_approved`): there the hold is removed, as before;
   - a line that is not held or has no pay due (409 `not_held`);
   - a second release (409 `already_released`);
   - an employee with no primary bank account (409 `no_bank`).
   Every release is audited (`payroll_run.hold_released`).
2. **Paying it.** `POST /payroll/runs/{runId}/holds/{employeeId}/release`, then the next bank advice export makes a new batch (sequence 2, 3, �) paying only salaries released since. With nothing new, an export returns the latest batch again. Batch 1 is unchanged.
   - The payslip, the run's totals and the journal stay as approved: the pay was computed and taxed in its own month.
   - The run's totals add `released` and `releasedNet`. The net-pay card reads "To N bank accounts � H on hold (?) � R released (?)".
3. **Database (migration 00033).**
   - `payroll_hold_releases`: append-only. Its insert policy repeats every rule above.
   - `payroll_bank_advices` gains `sequence`. A trigger makes each batch follow the one before it; a policy cannot read its own table.
   - An AFTER trigger checks every payment. It must be the net pay of the employee's line, a held line is paid only once released, and nobody is paid twice in a run. The trigger locks the run row while checking.
   - Two definer functions are owner-only. `payroll_release_has_bank` is granted to the application. The catalogue fingerprint moves from 266 to 269.
   - `db/tests/60` gains Asha's computed line as a fixture, because a payment must now match a line.
4. **Web.** The On hold tab shows each hold's status: "Held", or "Released <date> by <name>: <reason>".
   - Approvers on a locked run get Release, which opens a dialog asking for the reason. On success it says the salary "is paid in the next bank advice batch".
   - While the run is open, managers get "Remove hold". Its accessible name changed from "Release �'s salary" to "Remove the hold on �'s salary", so it is not confused with the new action.
   - A later batch downloads as `payroll-bank-advice-YYYY-MM-batch-N.csv`.
   - One existing test, "shows a locked month's changes without editing", asserted no /Release/ button on an approved run, which encoded the KL-101 gap. It now asserts no "Remove the hold" button. The reviewer judged this a legitimate requirement change, not a weakened test.

Reviews (Claude fallback reviewers; Codex is still blocked). The code review approved the change; the security review found nothing critical or high.
- **Accepted, test first:** separation of duties. Whoever computed the run could release its held pay. A Go test failed (200, not 403); the handler and the insert policy now refuse it, and `db/tests/61` checks the policy.
- **Accepted:** a stale error stayed visible when the release dialog opened. It is now cleared.
- **Recorded:**
  - The audit event names the run, not the employee. The append-only release row holds the employee, reason, releaser and time.
  - Release is offered on a held line with no pay due, or on the approver's own held line, where the API refuses it with a clear message.
  - If an approver releases someone outside the managers' bank-detail access, the managers' later exports refuse with `bank_scope`, and they cannot re-read the earlier batch until someone with wider access exports.
  - `no_bank` tells an approver whether an employee has a primary account (one bit, within the company), as intended.
  - The validation order returns 409 before 422 for an invalid reason on a line that is not held.
  - There are no tests yet for: two releases in one export, releasing before the first export, or an empty batch 1.
  - The real-API browser journey does not exercise a release.
## IMP-091: comparing a payroll run with the month before, 2026-12-13

Closes the "variance against last month" gap in KL-101 (PAY-005; the design's "Variance vs Oct" view). The rules are provisional defaults under the owner's "for decisions go with defaults please", recorded in BUSINESS_RULE_DECISIONS.md ("Variance against last month").

1. **What is compared.** A computed, approved or paid run against the approved or paid run of the calendar month before. A draft is not compared (409 `not_computed`). With no approved run the month before, the comparison says so (`previous: null`, no categories).
2. **How the change splits.** Every line now keeps `monthly_earnings` (the salary's full-month earnings, before proration) and `variable_earnings` (the month's one-time earnings, unprorated). So for each employee:
   - gross = monthly earnings + one-time earnings + paid-days effect (zero or negative).
   - Someone only in this run counts under **joiners** (their gross); only in the month before, under **leavers** (minus their gross).
   - For someone in both, the change splits into **revisions** (change in monthly earnings), **variable** (change in one-time earnings) and **paid_days** (loss of pay and part months).
   - The five categories therefore add up exactly to the change in gross, and the change equals the difference between the runs' gross totals. `people` counts those whose amount is not zero.
   - It is built from the lines alone: a run viewer needs no `payroll.salary.view`, which the salary tables' row-level security would otherwise have silently filtered.
3. **Database (migration 00034).** The two columns, NOT NULL DEFAULT 0, with checks: monthly ≥ 0, 0 ≤ one-time ≤ gross. Insert-only for the application, like the rest of the line. Existing lines are filled from the salary they were computed on and their own items: salary items come first on a line, so items after the salary's line count are one-time pay. The approved-run guard is disabled for that one statement only. Audit action `payroll_run.variance_viewed`.
4. **API.** `GET /payroll/runs/{runId}/variance` (`payroll.runs.view`, `manage` or `approve`, all-branch). Reading it is audited, because a category of one person is that person's pay. The property is `value`, not `amount`: the contract rules keep `amount` for billing.
5. **Web.** A fourth button, "Variance vs <Mon>", in This month's changes. It loads (and audits) only when opened. It shows the two months' gross and the change with its percentage, then one row per cause with its people, a bar scaled to the largest cause and the signed amount. Arrears and reimbursements have no row, because payroll runs do not pay them yet; a note says so.

Not done: arrears and reimbursements categories (no such pay exists yet); a per-employee breakdown; the migration's fill of existing lines has no automated test, because the test harness applies migrations before any fixture exists (local data only, no production data).
Reviews (Claude fallback reviewers, not independent of this agent's model; Codex is still blocked). The code review approved; the security review found nothing critical, high or medium.
- **Accepted, test first:** someone with no salary in the month before (a `no_salary` line, gross 0) who now has one was counted under revisions, not joiners. Lines left out for want of a salary now count as absent on their side. `TestPayrollRunVariance` gained Meera and failed (joiners 1, want 2), then passed.
- **Accepted:** new test cases for a month before that is only computed (nothing to compare with) and for a `no_salary` line; a zero change is shown in a neutral colour.
- **Recorded:** the backfill rewrites lines of locked runs with the guard off for one statement, derived from their own items and salary lines; a wrong derivation would fail the new checks or go unnoticed, and it has no automated test. A category of one person shows that person's change, to the same audience that can read the lines, and every read is audited.

Also in this unit (IMP-090 re-check): the real-API browser journey now holds a second employee's salary (Nila, seeded with a fictional account), approves, exports batch 1 without her, has the checker release her, and exports batch 2 paying only her (`e2e/real-api/payroll.spec.ts`; seed in `apitest/seed.go`).
### IMP-090 addendum: batch edge cases, 2026-12-13

Re-checking the release workflow (owner directive of 2026-12-13) found one gap and closed the test gaps recorded above.
- **Changed, test first:** with everyone due pay still on hold, the first export recorded an empty batch 1 (a bank file paying nobody). It is now refused with 409 `all_held` and nothing is recorded or audited; the web says "Everyone due pay in this run is on hold. Release a salary under This month's changes, then export." `TestHeldSalaryReleaseBatches` failed first (200, want 409).
- **Now tested:** two salaries released before the first export are both paid in batch 1; a later release goes alone into batch 2; three payments in all.
- **Now tested end to end:** the real-API journey holds, releases and pays a salary in batch 2 (IMP-091 commit).
- Still recorded, unchanged: the audit event names the run; Release is offered on lines the API then refuses; the `bank_scope` effect on managers after a release.
## IMP-092: off-cycle payroll runs, 2026-12-13 (specification, written before the code)

Closes the "off-cycle runs" gap in KL-101 (PAY-005; the design's "Off-cycle run" button: "For bonus, full & final settlement or corrections outside the monthly run. Add employees and amounts, then approve."). Provisional defaults under the owner's "for decisions go with defaults please", recorded in BUSINESS_RULE_DECISIONS.md ("Off-cycle runs"). Full and final settlement itself stays blocked (HR-011: unapproved exit, notice and gratuity rules); an off-cycle run can pay a settlement's one-time amounts once those are decided by hand.

1. **What it is.** A payroll run of kind `off_cycle` for a month (the tax month it counts in) with its own pay date in that month or the next. Any number per month; the monthly run stays one per month (kind `regular`). Each gets a label (3 to 80 characters, for example "Diwali bonus").
2. **Inputs.** One-time pay and holds only. No loss of pay; no salary. Only people with an entry are in the run.
3. **Computation (provisional).** Gross = the run's one-time earnings; one-time deductions are deducted.
   - EPF on the earnings whose component is PF wages, at the monthly rules, without the monthly ceiling already used that month (conservative: may deduct more than a combined calculation would). ESI, PT and LWF are not charged in an off-cycle run.
   - TDS on the extra income at the margin: tax on (the projection + the taxable earnings) less tax on the projection. *Changed while building:* the projection is rebuilt rather than read from the latest regular line, because that line can be stale (computed before a revision) or absent. It is what approved runs of any kind paid this tax year up to the month (this run aside), plus the regular taxable salary in force for each month still to be paid to March or the exit, the month itself included unless its monthly run is already approved (`payrun.OffCycleProjection`). With no salary it is the year so far.
   - Approved off-cycle runs count in every later computation's year to date (taxable, TDS, PT half-year gross), including the regular run of the same month.
4. **Lifecycle.** Exactly the monthly run's: draft, computed, approved (by someone other than whoever computed it; locks it), disbursed. Register, journal, bank advice (with batches and releases) and payslips work per run.
5. **What it is not in.** The comparison with the month before compares regular runs only. Statutory dues and filings are unchanged by this unit.

**Built (2026-12-14).**

- **Database (migration 00035).** `payroll_runs.kind` (`regular` or `off_cycle`, default `regular`) and `label`, with a check that a label is present only on off-cycle runs and is 3 to 80 characters. The application inserts both and can never update them, because its UPDATE grant is still only status and pay date. The `UNIQUE (tenant_id, period)` constraint is now a partial unique index over regular runs. The trigger `app.payroll_off_cycle_inputs` refuses loss of pay in an off-cycle run, and refuses a regular line paid without a salary. That replaces the old check `(error = no_salary) = (salary_id IS NULL)`, which off-cycle lines (no salary) would break; the narrower check `no_salary → no salary` stays. DB test 63 was RED at 34 and GREEN at 35. The catalogue fingerprint went to 270, and test 10 records the change. While writing the migration I first dropped the wrong unnamed check (`check1`, the net-pay rule), and DB test 59 caught it.
- **API.** The create body takes `kind` and `label`, with 422 `/label` both ways. Only a second regular run in a month is 409 `run_exists`. `compute` branches by kind (`computeRegular` and `computeOffCycle`), sharing `loadSettings`, `loadInputs` (salary, one-time pay, loss of pay, holds, bank) and `storeLines`. An off-cycle run with no one-time pay is 409 `no_inputs`. Loss of pay in an off-cycle run is 409 `off_cycle_input`. The variance of an off-cycle run is 409 `not_regular`, and a regular run's comparison looks only at regular runs. The regular year to date now counts approved off-cycle runs of the same month. Runs and payslips (list and detail) carry `kind` and `label`, and payslips are ordered by month, then pay date.
- **Web.** An "Off-cycle run" button on the runs list and an "Off-cycle" button in the run header (as in the design) open one dialog (`open-run.tsx`). It asks for a name, the month (default: the current month, or the run's) and the pay date. Lists show "Diwali bonus · November 2026" with an Off-cycle tag. The run page is headed by the name, with "Off-cycle · November 2026" beneath it, and a tab "One-time pay and holds" without the loss-of-pay and variance pills. Its people come from `/payroll/employees`, the audited payroll list, filtered to those employed in the month, because the run has no lines until someone is paid in it. Without salary access (a custom role holding only `payroll.runs.manage`) the tab says why no one can be picked. Export file names carry the run (`payroll-register-2026-11-off-cycle-diwali-bonus.csv`). Payslips are named after the run.
- **Tests.**
  - `payrun` has 6 off-cycle tests, including `TestOffCycleProjection`.
  - `TestOffCycleRun` (integration) covers the refusals (409 and 422), 403 for finance, the one-line run, the marginal TDS on a ₹10,00,000 bonus, maker-checker approval, the December projection rising by each approved bonus, listing, paying and Asha's two November payslips. The first version used a ₹1,00,000 bonus whose TDS was rightly 0 inside the rebate band, so it tested nothing. It also missed the same-month year-to-date rule, which a mutation (dropping the same-month clause) survived. A December award approved before December's monthly run is recomputed now kills that mutant.
  - Web: `offcycle.test.tsx` (7 tests, RED first) and new `payroll-logic` cases. The mock e2e fixtures list an off-cycle run. The real-API journey opens "Festival bonus" from the run header, pays Kavin ₹20,000 through maker-checker and reads the payslip by its name.
- **Not done.** Statutory dues (`statutory`) are per run and unchanged, so an off-cycle run's EPF and TDS show in its own run. The EPF ceiling is not netted against the month's monthly run. The bank advice is unchanged: batches are per run, and each batch reference ends in part of its own id, so references stay distinct across runs. Its narration still reads `Salary <month>` for an off-cycle payment.
- **Review.** Independent read-only Codex review (Codex CLI 0.172.0, first successful run since it was blocked): no defects at any severity. My own note, not from the review: a monthly run reads the year to date when computed, so an off-cycle run of the same month approved after that is counted only if the monthly run is computed again. There is no stale-run warning yet (KL-101).

## IMP-093: arrears from back-dated salary revisions, 2026-12-14 (specification, written before the code)

Closes the "arrears" gap in KL-101 (PAY-005; the design's "Arrears" tab under "This month's changes": "Arrears are worked out automatically when a revision is saved with an earlier effective date", and its "Arrears" row in "Variance vs Oct"). Provisional defaults under the owner's "for decisions go with defaults please", recorded in BUSINESS_RULE_DECISIONS.md ("Arrears from back-dated revisions"). Not a statutory rule; the tax and EPF treatment needs a CA's review before go-live.

1. **When arrears arise.** A month is owed arrears when its monthly run is approved or paid, and the salary revision now in force on the person's last day employed in that month is not the one the month was paid from (a revision was saved later with an earlier effective date). A month paid without a salary (the `no_salary` line) that a later revision now covers is owed too.
2. **Where they are paid.** Worked out each time a monthly run is computed, for the people in that run (employed in its month), for every earlier month. Never in an off-cycle run. People who have left before the run's month are not paid arrears here: that waits for full and final settlement (HR-011).
3. **How much (per month).** Due: each component of the revision now in force, prorated by that month's stored paid days over its period days, rounded as the run rounds (`payrun.prorate`). Paid: the same from the revision the month was paid from (nothing if none), plus arrears for that month already paid in approved or paid runs. The month's arrears are due less paid, and only when that is above zero. A back-dated decrease is never recovered automatically: payroll enters a one-time deduction if it is to be recovered.
4. **On the payslip.** One earning, "Salary arrears" (code ARREARS, no component), in gross. Its taxable part is the change in taxable components and its PF wages the change in wage components (each kept between zero and the arrears). It counts in this month's EPF, ESI contribution, PT and TDS (taxed when paid; relief under section 89 for earlier tax years is the employee's claim, Form 10E). ESI coverage is still decided on the monthly salary. *Provisional:* EPF strictly belongs to the wage month and its ceiling; here it is charged in the month paid.
5. **Stored.** One row per person and month (`payroll_run_arrears`): the revision paid now and the one paid then, the revision's effective date and when it was recorded, the amount, its taxable and PF-wage parts, and the arrears for that month already paid when it was computed. The line keeps its arrears total (`arrears_earnings`) so the comparison with last month shows an "Arrears" category.
6. **No double payment.** Approving a run whose arrears for a person and month assumed a different amount already paid (another run paying the same arrears was approved since) is refused with 409 `arrears_changed`: compute it again. The database refuses it too.
7. **Shown.** The run's changes get an "Arrears" pill: who, the revision's effective and recorded dates, the months with their amounts, the total and a tag "Same tax year" or "Earlier tax year · relief". Read with the run's inputs (run viewers, managers and approvers).
8. **Not in this unit.** Revisions that take effect mid-month (proration between two revisions) are the next unit; until then a month is paid wholly from the revision in force on its last day employed, and arrears follow the same rule. The payslip does not split arrears by year.

**Built (2026-12-14).**

- **Calculation.** `payrun.Arrears` works out each month's arrears from the revision due and the revision paid, both prorated by that month's stored paid days, less the arrears already paid. It pays only a total above zero, and keeps the taxable and PF-wage parts within the amount. `Compute` takes them as `Employee.Arrears` and adds one "Salary arrears" item (code ARREARS, no component) to gross, taxable income and PF wages. It records them as `Line.ArrearsEarnings`.
- **Database (migration 00036).**
  - `payroll_run_arrears` has one row per person and month, with the arrears already paid (`prior`). It has the same locking guard as the run's other rows, and select, insert and delete policies like the lines (no update grant).
  - The trigger `app.payroll_arrears_row` fills the revision's effective date and recorded time; the application cannot write them. It refuses a row for an off-cycle run, for a month not before the run's, or with a revision that is not the person's or that takes effect after the month.
  - The trigger `app.payroll_arrears_unchanged` checks approval. It takes a lock per company, then re-reads what other approved or paid runs have paid for each person and month. It refuses (23514) when that is no longer `prior`, and outside READ COMMITTED (25001; see Review).
  - `payroll_run_lines.arrears_earnings` is checked to be within gross less one-time pay.
  - DB test 64 was RED at 35 and GREEN at 36, and the catalogue fingerprint went to 272.
- **API.**
  - `computeRegular` reads the earlier approved or paid monthly lines of the people in the run whose revision in force for that month is not the one paid, the arrears already paid, and both revisions' components. It stores the rows with the lines. `loadInputs` and the arrears share a new `salaryLines`.
  - The run's inputs carry `arrears`, by person, months oldest first. Approval takes the same lock and returns 409 `arrears_changed` before the database would refuse.
  - The variance gains an `arrears` category, and paid days exclude arrears.
- **Web.**
  - The run's changes have an "Arrears" pill, monthly runs only, placed after One-time pay as in the design. It lists who is owed, the revision's saved and effective dates, how the arrears were worked out ("₹2,500 a month × 2 months (Sep 2026 to Oct 2026)" or each month), the amount, and "Same tax year" or "Earlier tax year · relief". It has a note on section 89 relief and no add button.
  - The variance shows an "Arrears" row, and the `arrears_changed` refusal has its own text.
- **Tests.**
  - `payrun`: 10 arrears tests.
  - `TestArrearsFromBackDatedRevisions` runs September and half of October on the old salary, then an increment recorded in November, effective 1 September. November pays both months exactly and shows them in the variance. December, computed before November was approved, is refused with 409 and owes nothing once computed again. A second increment effective 1 October is paid for October (the rest, after the first increment's arrears), November and December, and none for September. An off-cycle run pays none.
  - Mutants:
    - Dropping the already-paid arrears in the API was caught by the integration test.
    - Removing the lock from the approval trigger was caught by the new two-connection check, where both runs were approved.
  - Web: `arrears.test.tsx` (3), new `payroll-logic` cases, `variance.test.tsx` with the arrears row, and the mock e2e Arrears pill. The real-API journeys do not pay arrears; the integration test covers the whole path.
- **Not done.** Mid-month revisions (next unit). Arrears of leavers (full and final settlement). EPF by wage month. Recovering a decrease. A year-wise split on the payslip.
- **Review.** Independent read-only Codex review (Codex CLI 0.172.0) found no critical, high or low defects. It found one **medium** concurrency defect: the database approval check might use a snapshot taken before the lock, so two runs approved at once by direct updates could both pay the same arrears.
  - *Assessed:* under READ COMMITTED, which the API always uses, PL/pgSQL takes a fresh snapshot for each statement, so the check after the lock sees the earlier commit. A transaction-wide snapshot (REPEATABLE READ, SERIALIZABLE) could miss it.
  - *Fixed:*
    - The trigger refuses approval with arrears outside READ COMMITTED.
    - `db/tests/two-connection.sh` approves two runs owing the same arrears at the same moment: one is approved and the other refused. It also checks that approval under REPEATABLE READ is refused.
  - The lock mutant fails this check.

## IMP-094: mid-month salary revisions, 2026-12-14 (specification, written before the code)

Closes the "mid-month revisions" gap in KL-101 (PAY-004, PAY-005): until now a month was paid wholly from the revision in force on the person's last day employed. Provisional default under the owner's "for decisions go with defaults please", recorded in BUSINESS_RULE_DECISIONS.md ("Mid-month salary revisions"). Not a statutory rule.

1. **Segments.** The employed part of the month (joining to exit, within the month) is split at each revision's effective date. The first revision covers from the start of the employed part even when it takes effect later in the month (a salary recorded a few days after joining is not unpaid for those days, as before).
2. **Paid days.** The month's paid days (period basis less days not employed less loss of pay, as now) are shared among the segments in proportion to their calendar days, in tenths of a day, rounded down, with the remainder to the last segment. Loss of pay is therefore spread over the month, because its dates are not recorded.
3. **Pay.** Each segment's components are prorated by its paid days over the period's days, per component, rounded to the rupee half up (as now), and the same component's amounts are added across segments. One segment gives exactly today's result.
4. **What stays on the last revision.** The line's salary (`salary_id`), its full-month earnings (comparison with last month), ESI coverage and the TDS projection of the months still to come use the revision in force on the last day employed. In the comparison, the part month before a revision falls under "Loss of pay and part months".
5. **Each line records what it paid.** A new table `payroll_run_line_salaries` (migration 00037) holds, for each line, the revisions it paid and each one's start and paid days, with the run's locking guard; existing lines get one segment, their own salary for all their paid days. Rebuilding the paid segments later from when revisions were recorded was considered and rejected: a revision saved while a run is being computed could carry an earlier time than the computation without having been read by it, and its arrears would be lost.
6. **Arrears (IMP-093) follow the same rule.** For an earlier month, what was paid is the line's recorded segments; what is due is the segments of the revisions in force in that month now. A month is considered when a revision now in force in it is not among the recorded ones, so a back-dated revision taking effect mid-month is paid for its part of the month. The arrears row names the latest-recorded such revision.
7. **No contract change.** The run's screens are unchanged; showing the segments on the payslip is left for the payslip unit.

**Built (2026-12-14).**

- **Engine.**
  - `payrun` gains `Revision`, `Part` and `Segment`. `Employee.Earlier` and `SalaryFrom` hold the revisions before the one in force on the last day.
  - `Compute` splits the employed part of the month (`split`), prorates each part's components and adds them per component (`partPay`), and returns `Line.Segments`.
  - `Arrears` takes the parts the month was paid from (`Paid []Part`) and the revisions now in force (`Due []Revision`, split the same way, with the month's employed `From` and `To`).
- **Database (migration 00037).** `payroll_run_line_salaries` holds one row per line and revision: position, salary, start, end and paid days.
  - A row trigger fills the run from the line, after checking the manager permission first. It refuses a part of an off-cycle line, one outside the run's month, or one from a revision that is not the employee's or not in force by the part's end.
  - A deferred constraint trigger, run after inserts and deletes, keeps each line's parts whole: positions 1 to n, back to back, paid days adding up to the line's, the last on the line's salary. Parts go only with their line.
  - The table has the run's locking guard, select, insert and delete policies like the line items, and no update grant.
  - Existing monthly lines get one part (backfill checked on an approved line, a leaver and an off-cycle line).
  - DB test 65 was RED at 36 and GREEN at 37. The catalogue fingerprint went to 274.
- **API.**
  - `revisionsInForce` lists each person's revisions in force in the employed part of a month. It uses one `inForce` condition, shared with the arrears query.
  - `loadInputs` fills the revisions, and computing stores each line's parts with it (`storeParts`).
  - `loadArrears` now picks the earlier months with a revision now in force that the line's recorded parts do not include. It compares those revisions, split, with the recorded parts, and names the latest-recorded unpaid revision. A line with a salary but no parts (only a direct write could make one) counts as paid wholly from its salary.
  - No contract or screen change.
- **Tests.**
  - `payrun`: 11 segment tests (halves, loss of pay spread 9.0 and 18.9, the fixed 30-day remainder, a joiner whose first salary starts after joining, three revisions with a component in one, refusals, and arrears against whole and part-paid months and a joiner's month). The 10 arrears tests were moved to the new types.
  - `TestMidMonthRevisions`:
    - September is split 13.5 and 13.5 days around a 16 September increment, with 3 days' loss of pay.
    - A revision effective 21 August, recorded after both were approved, is owed for August's last 11 days and the first half of September. That half is owed against the recorded parts, and August against its line's salary once its parts are removed.
    - Nothing more is owed in November.
  - Mutants:
    - Treating each earlier month as paid wholly from the line's salary fails `TestMidMonthRevisions`.
    - Without the no-parts fallback, the test fails too, and the database refuses the row naming one revision as both paid and due.
- **Not done.** Loss of pay dated within the month (next unit). The parts on the payslip. ESI coverage and the TDS projection use the last revision.
- **Review.** Independent read-only Codex review (Codex CLI 0.172.0) found no critical, high or low defects. It found one **medium** defect: the table did not enforce that a line's parts are whole.
  - *Fixed:* the deferred constraint trigger above, with cases for a gap, an overlap, wrong paid days, the wrong last salary and a missing first position. Also the no-parts fallback, with its test.
  - A focused Codex re-check of the fix found one more **medium**: the check ran only after inserts, so a manager could delete one part. *Fixed:* it runs after deletes too. Test 65 refuses deleting one part or all of a live line's parts, and a line's deletion still takes its parts.
  - Codex also noted, and did not report as a defect, that a month with no paid days splits zero among the parts.

## IMP-095: loss of pay from unpaid leave, 2026-12-14 (specification, written before the code)

Closes "loss of pay from attendance and leave" in KL-101 (PAY-005), as far as the decided rules allow. Provisional default under the owner's "for decisions go with defaults please", recorded in BUSINESS_RULE_DECISIONS.md ("Loss of pay from leave"). The deduction itself is the one the Code on Wages, 2019 permits for absence from duty (s.18(2)(b)), in proportion to the absence (s.20). The text was read in the India Code consolidation dated 21 November 2025; its commencement was not independently checked. Which days are unpaid is company policy: the leave types marked unpaid.

1. **Unpaid leave counts by itself.** Computing a monthly run counts each person's approved leave of an unpaid type on the dates it covers within the part of the month they were employed, as the leave module counts them now. Weekly off days and the employee's published holidays are left out, and the half days at the start or end count half. These days are dated loss of pay. Pending, rejected and cancelled leave never counts.
2. **Entered loss of pay stays.** The run's entered days (`payroll_run_lop`) are loss of pay other than leave, for example an absence. They are undated. A person's loss of pay is the two added. As before, it may not exceed the days they can be paid (409 `invalid_inputs`).
3. **Attendance does not charge pay.** Absence rules (shifts, grace, half-day thresholds) are not decided (BR-ATT-001), so a day without punches is never treated as unpaid.
4. **Dated days fall in their part of the month (IMP-094).** Each part's share of the paid days is weighted by its calendar days less its unpaid-leave days, so leave before a mid-month revision reduces the first part. Undated days stay spread. Arrears for an earlier month weight the revisions now in force the same way, from that month's unpaid leave as it stands now.
5. **Stored and checked at approval.** Each line keeps the unpaid-leave days it charged (`payroll_run_lines.lop_leave_days`, migration 00038, within `lop_days`). Approving re-counts each person's unpaid leave. If it differs from what was computed (leave approved or cancelled since), approval is refused with 409 `leave_changed` and the run must be computed again. Off-cycle runs take no loss of pay, as before.
6. **Contract and screen.**
   - Each `LossOfPay` entry of the run's inputs gains `leaveDays` and `leave` (each unpaid request in the month: type, dates, days in the month). `days` is the entered days, 0 when only leave applies.
   - The Loss of pay tab lists everyone with either, with columns Employee, Unpaid leave, Entered and Total. Only entered days can be cleared. The empty state says unpaid leave is counted when the run is computed.

### IMP-095 built, 2026-12-14

- Engine (`payrun`): `DatedLOP` days are checked (within the days employed, more than nothing and at most a day, one entry a date, within the total loss of pay) and weight each salary part by its calendar days less its unpaid leave. `Line.LOPLeaveTenths` records the dated part. Arrears weight the revisions in force now the same way.
- Database (migration 00038): `payroll_run_lines.lop_leave_days` and `payroll_run_line_salaries.lop_leave_days`, each checked against its bounds. `app.payroll_unpaid_leave(employees, from, to)` is SECURITY DEFINER, gated by the payroll run permissions and the bound tenant, and covers at most 62 days. Trigger `leave_requests_payroll_lock` takes a per-company advisory lock on any leave decision into or out of approved.
- API: computing adds each person's unpaid leave to the entered days. Approval takes the same lock, re-counts, and refuses with 409 `leave_changed` if a line or part differs. The run's inputs list unpaid leave per person, with requests and days.
- Screen: the Loss of pay tab has columns Employee, Unpaid leave, Entered and Total, and only entered days can be cleared. Recording loss of pay remains possible for a person who only has unpaid leave.

### IMP-095 review, 2026-12-14

- **Independent review:** Codex CLI, `codex exec -s read-only`.
  - It confirmed that the day counting matches `leave/requests.go` and that the function's tenant and permission gate holds.
  - It found one medium issue: approval re-counted leave without a lock shared with leave decisions, so a decision committing in between could be missed. Fixed with the advisory-lock trigger and a lock taken before the recount.
  - A focused re-check of that fix found no material issue. It confirmed that no status path bypasses the trigger and found no deadlock risk.
  - Codex did not run tests.

## IMP-096: PAN and salary TDS without a valid PAN, 2026-12-14 (specification, written before the code)

Closes "the PAN check and s.206AA rate" in KL-101 (PAY-005, HR-009). This is a provisional default under the owner's directives of 2026-12-13 and 2026-12-14, recorded in BUSINESS_RULE_DECISIONS.md under "Salary TDS without PAN".

**Research.** CBDT Circular 08/2013 (salary TDS, FY 2013-14), para 4.8.1, was read in the official text hosted by the Department of Revenue. It says:
- Without a PAN, the employer deducts at the higher of the rate in the Act, the rates in force, or 20%.
- No tax is deducted when the income computed for s.192 is below the taxable limit.
- Above the limit, the average rate is compared with 20%, and the higher applies.
- Cess is not added when tax is deducted at 20%.

The same rule is repeated in each year's salary circular (secondary sources say it is unchanged for 2025-26). Under the Income-tax Act 2025, in force from 1 April 2026, secondary sources name s.397 as the successor provision. Its text was not read: incometaxindia.gov.in and indiacode.nic.in refuse automated fetches (403). An inoperative PAN (one not linked to Aadhaar) is treated as not furnished (Circular 3/2023; secondary). The rule is a versioned statutory default, `NoPANRules` (rate 20%, effective from 1 April 2026), with this source.

1. **PAN on the employee record.**
   - Stored in `employee_tax_ids`, one row per employee (migration 00039). The PAN is sealed with the field cipher, bound to the company and employee. Only the last five characters are stored in clear, for the masked display `•••••3412K` (design: Profile "Statutory IDs", Payslips).
   - Status is operative or inoperative. Payroll or HR marks a PAN inoperative. There is no link to the Income Tax Department.
   - Format check: five letters, four digits and a letter, with the fourth letter P for an individual.
   - Reading the masked PAN, setting it and revealing it use the employee financial-identifier permissions (`employees.bank.view` and `employees.bank.manage`, scoped to the employee as for bank accounts). There is no deletion.
   - Revealing the full PAN needs a reason (3 to 200 characters) and is audited (`employee.pan_revealed`, with the reason). Setting it is audited (`employee.pan_set`).
2. **Payroll.**
   - When a run is computed, an employee with no PAN, or with an inoperative one, is taxed by the rule: nothing below the taxable limit; otherwise the higher of the year's tax at the rates in force and 20% of the total income (no cess at 20%), spread over the months left as usual. Off-cycle runs tax their margin the same way.
   - The line is flagged `no_pan`, and keeps the masked last five characters it was computed with (`payroll_run_lines.pan_last5`), so the payslip shows the PAN as it was.
   - The run reads PANs only through `app.payroll_employee_pans`, a SECURITY DEFINER function gated by the run permissions that returns the last five characters and the status, never the PAN.
3. **Design conflict (IMP-074).** The payroll design lists a missing PAN among the errors that stop a payslip from computing ("Fix the profile, then recompute"). The law requires deducting at the higher rate, not withholding pay. So the person is computed and listed among the review's exceptions as "PAN missing: tax at the higher rate (s.206AA)". Approval is not blocked.
4. **Screens.**
   - The employee profile gets a "Statutory IDs" card, masked by default, with Reveal (asks for the reason) and Edit for those allowed.
   - The run review lists people without a PAN.
   - The payslip shows the masked PAN or "Not furnished".

### IMP-096 built, 2026-12-14

- Statutory rules: `NoPANRules` (20% from 1 April 2026, tagged secondary) and `NoPANTax`, which returns nothing when the year's tax is nothing (below the limit, rebate included) and otherwise the higher of that tax and 20% of the taxable income, with no cess.
- Engine (`payrun`): `Employee.NoPAN` makes the year's tax follow the rule before it is spread over the months left, in monthly runs and in the margin taxed by off-cycle runs (`yearTax`). The line is flagged `no_pan`.
- Database (migration 00039): `employee_tax_ids` (sealed PAN, last five characters, operative or inoperative; restrictive policies on the financial-identifier permissions within the caller's scope; column-level UPDATE; no DELETE), `payroll_run_lines.pan_last5`, the `no_pan` line flag, and `app.payroll_employee_pans` (SECURITY DEFINER, gated by the run permissions and the bound company; last five characters and status only). The audit actions `employee.pan_set` and `employee.pan_revealed` are registered.
- API: `GET`/`PUT /employees/{id}/pan` and `POST /employees/{id}/pan/reveal`. The PAN is sealed with the context `acube-pan-v1`, the company and the employee. The reveal reason is kept in the audit event's details (`db.RecordAuditDetails`); the PAN itself never is. Computing a run reads the PANs, flags and counts people without an operative one (`counts.noPan`), and keeps the last five characters on each line; the payslip shows them masked.
- Screens: the profile tab is "Bank & IDs" as in the design, with a "Statutory IDs" card showing the PAN masked, a Reveal button that asks for one of the design's four reasons and an optional note, and Edit (format checked, an inoperative box). The revealed PAN lives only in the page's state. The run review lists "N employees have no valid PAN" as a warning, the line shows "No PAN", and the payslip shows the masked PAN or "Not furnished".
- Demo: Kavin has a fictional PAN; Nila has none, so the demo run shows the exception.
- Test order: the statutory, engine, database and employee API tests and the web tests were written first and seen failing. The payroll integration test (`TestSalaryTDSWithoutPAN`) was written after the loading code. `TestYearToDateCarriesIntoNextMonth` now files a PAN for its employee, since its expected TDS assumes one.

### IMP-096 review, 2026-12-14

- **Independent review:** Codex CLI, `codex exec -s read-only`, across tax, security, database, payroll reads and the screens.
  - Codex confirmed that the no-PAN tax is applied to the year's figure before year-to-date TDS is subtracted, and that off-cycle runs apply it to both projections before taking the margin. It found nothing wrong in the cipher context, the permission and branch checks, the reveal audit, the migration (constraints, grants, policies, Down) or the payroll reads.
  - One finding: the Statutory IDs card kept a revealed or saved PAN in its state when the profile switched to another employee, so one person's PAN could show on another's profile. Fixed test-first: a test reveals a PAN, switches the profile and asserts it is gone (it failed before the fix); the card is now keyed by employee.
  - A focused re-check of the fix found no further issue.
  - Codex did not run tests.

## IMP-097: gender on the employee record and the women's professional-tax table, 2026-12-14 (specification, written before the code)

Closes "the women's professional-tax concession (no gender field)" in KL-101 (PAY-005, HR-001). This is a provisional default under the owner's directives of 2026-12-13 and 2026-12-14, recorded in BUSINESS_RULE_DECISIONS.md under "Professional tax for women".

**Research (2026-12-14).**
- Maharashtra: Schedule I entry 1 of the Profession Tax Act 1975, as published in the MahaGST rate schedule (official, read). Women pay nothing up to ₹25,000 a month and ₹200 above it (₹300 in February) from 1 April 2023. From 1 April 2015 to 31 March 2023, the women's nil band ended at ₹10,000. The statutory rules already hold the 2023 table (`PTRules` "MH", `Women`).
- Karnataka (Act 33 of 2025) and West Bengal (Finance Bill 2026): the Gazette texts, read on non-official hosts, have no sex-based slab.
- The other states that levy the tax: no women's slab found, but only in secondary sources. Gujarat and Tamil Nadu have conflicting secondary claims and need a primary check before anyone relies on "none".
- The rules keep a women's table per state version, so another state can be added as configuration.

1. **Record.** `employees.gender`, optional: female, male or other, the design's choices (Profile, Personal: "Gender"). It is shown and edited with the rest of the record, under the records permissions. Migration 00040 adds the column and `app.app_set_employee_gender(employee, version, gender)`, a SECURITY DEFINER function with the same permission, branch-scope and version checks as `app_update_employee`. It sets the gender and audits `employee.updated` with the field name, never the value. Creating and editing an employee call it in the same transaction when gender is given or changed.
2. **Payroll.** A monthly run computes PT with the state's women's table when the employee's gender is female and the state version has one. Every other case, including other and not recorded, uses the general table. Off-cycle runs take no PT, so they are unchanged. Nothing new is stored on the line: the PT amount is already kept.
3. **Screens.** The profile's Personal details show Gender ("—" when not recorded). The Add employee form and the Edit details dialog have a Gender select (Not recorded, Female, Male, Other).

### IMP-097 built, 2026-12-14

- Database (migration 00040): `employees.gender` (female, male or other; checked) and `app.app_set_employee_gender(employee, version, gender)`, SECURITY DEFINER with `app_update_employee`'s checks (permission, current branch scope, company, version), a no-op when the value is unchanged, and the audit event `employee.updated` with `{"fields": ["gender"]}`.
- API: `Employee.gender` (nullable), optional `gender` on create and patch (null clears). Creating sets it in the same transaction after `app_create_employee`. A patch calls `app_update_employee` only when other fields change, then `app_set_employee_gender` with the version the record has at that point. One ETag comes back. A patch with nothing different changes nothing.
- Engine: `Employee.Female` chooses the state's women's table in `professionalTax` (monthly schemes; the half-yearly schemes have no women's table). A monthly run reads it from the record; off-cycle runs and arrears take no PT.
- Screens: Gender (optional) in Add employee and Edit details (Not recorded, Female, Male, Other), and in Personal details.
- Test order: the database, engine, employee API, payroll and web tests were written first and seen failing. The employee API test first expected one gender audit event; setting it at creation is a second, as specified, so the test was corrected to two.

### IMP-097 review, 2026-12-14

- **Independent review:** Codex CLI, `codex exec -s read-only`, across the definer function, create and update, payroll, privacy and the screens. No findings. Codex confirmed the function's permission, branch, company and version checks and its field-name-only audit; that the second write in a patch uses the version the record has after the first; that PT uses the women's table only for women; and that gender appears only on the permission-checked record. Codex did not run tests.

## IMP-098: unlocking an approved payroll run (PAY-005, PAY-012, BR-APR-001), 2026-12-14

**Sources.** PRD module acceptance: "locked months cannot change without an approved, audited unlock". Glossary: "Locked month: a payroll month that cannot change without an approved unlock". WORKFLOWS.md payroll: `BR-APR-001` (who approves and who can unlock) is open. Design 2026-12-12 `Payroll.dc.html`: the lock chip reads "Locked", titled "November locked · unlock needs admin approval"; the design has no unlock control, so the request and its decision are added in the run's own style (IMP-074 conflict: a gap, not a contradiction). Rules are provisional defaults under the owner's directive to go with recommended defaults, recorded in `BUSINESS_RULE_DECISIONS.md` ("Unlocking an approved payroll run").

**Rules.**
1. Only an **approved** run can be unlocked. A run marked paid cannot: the money has moved, so a correction is made through arrears or an off-cycle run (409 `run_paid`).
2. Not once its **bank advice** has been exported (409 `bank_advice_exported`) or a **held salary released** (409 `hold_released`): a payment file may be with the bank.
3. Not when a **later run** is approved or paid (409 `later_run_approved`): a later period, or the same period approved after this one. Its tax projection counted this run.
4. **Two people.** A `payroll.runs.manage` holder requests the unlock with a reason (3 to 300 characters). A `payroll.runs.approve` holder who did not request it approves it (403 `maker_checker`) or declines it with a note. One open request per run (409 `unlock_pending`). Rules 1 to 3 are checked again when it is approved.
5. **Approving the unlock returns the run to draft**: its approval is cleared and kept on the unlock record (who approved and when), its lines stay until it is computed again, and it must be computed and approved again (maker-checker as before).
6. **Later computed runs.** A run computed before an earlier run of the tax year was unlocked cannot be approved until computed again (409 `earlier_run_unlocked`), because its year-to-date figures may change. Approving and unlocking are serialised per company (review fix).
7. **Audit:** `payroll_run.unlock_requested`, `payroll_run.unlock_declined` and `payroll_run.unlocked`, on the run.

**Database (migration 00041).** `payroll_run_unlocks`: run, reason, requester and time, status (`pending`, `approved`, `declined`), decider, time and note, and the approval undone. The application inserts only run and reason, and updates only status and note; triggers set who and when, refuse any other change, lock the run and check rules 1 to 3 on approval, and an AFTER trigger (owner's rights) returns the run to draft. The run's transition trigger allows `approved` to `draft` only in the transaction that approved an unlock of that run. Restrictive policies: reading by run viewers, managers and approvers; requesting by managers; deciding by approvers other than the requester. One pending request per run (partial unique index).

**API.** `PayrollRun.unlock`: the open request (`id`, `reason`, `requestedBy`, `requestedAt`, `youRequested`) or null. `POST /payroll/runs/{runId}/unlock` (manage; body `{reason}`), `POST /payroll/runs/{runId}/unlock/approve` (approve), `POST /payroll/runs/{runId}/unlock/decline` (approve; body `{note}`); each returns the run detail.

**Screen.** On an approved run the lock chip's title says an unlock needs an approver. Managers get **Request unlock** (dialog with a reason). While a request is open, an alert under the header says who asked and why; approvers who did not ask get **Approve unlock** and **Decline**; the requester sees that it waits for an approver.

### IMP-098 built, 2026-12-14

- **Database (migration 00041):** `payroll_run_unlocks` with column grants (insert run and reason; update status and note), the restrictive policies of the specification, a partial unique index for one open request, and append-only deletes. `app.payroll_unlock_allowed` checks rules 1 to 3 on the locked run, with a message per rule. The definer trigger `app.payroll_unlock_write` sets requester, decider and times, keeps everything else and refuses a second decision. The definer AFTER trigger `app.payroll_unlock_apply` returns the run to draft. `app.payroll_run_transition` allows `approved` to `draft` only when an unlock of that run was approved in the same transaction (`decided_at = now()`), and clears the approval.
- **API:** `requestPayrollRunUnlock`, `approvePayrollRunUnlock`, `declinePayrollRunUnlock` (`unlock.go`) check the same rules first, so a refusal has its own code. `PayrollRun.unlock` comes from a lateral join in `runSelect`, on lists and details. `approvePayrollRun` refuses with `earlier_run_unlocked` when an earlier run of the tax year was unlocked after this run was computed.
- **Web:** the lock chip's title ("November locked · unlock needs an approver"; a paid run says it is corrected through arrears or an off-cycle run), **Request unlock** for managers, an "Unlock request" region with **Approve unlock** and **Decline** for other approvers, and one dialog for the three steps with refusals worded for unlocking (`unlockRefusal`).
- **Design:** the design has the lock chip only. The request, the region and the dialogs follow the run page's own alert and dialog patterns (IMP-074: a gap, not a conflict).
- **Test order:** `db/tests/69` failed first (42P01, no table); `TestPayrollRunUnlock` failed first (404, no operation); `unlock.test.tsx` failed first (7 of 7). The DB test's refusals all share 55000, so it asserts each one's message.

### IMP-098 review, 2026-12-14

- **Independent review:** Codex CLI, `codex exec -s read-only`, two passes. Codex did not run tests.
- **Finding 1 (fixed): race between unlocking a run and approving a later one.** Each locked only its own run row, so both could commit, leaving an unlocked month under an approved later month. Fix (rule 6 of the specification): a per-company lock `payroll-lifecycle:<tenant>`, taken by the API first in request, approve-unlock and approve-run, and in the database by `app.payroll_lifecycle_lock` (unlock checks) and inline on `computed` to `approved`. That transition also refuses a run computed before an earlier run of its tax year was unlocked, so whichever commits first, the other is refused. Both need READ COMMITTED (refused otherwise, as for arrears). Test: `two-connection.sh` races both orders; with the locks removed (mutation run), both orders ended `draft` under `approved`.
- **Finding 2 (fixed, re-check): lock-order inversion.** A direct UPDATE locked its row before its row trigger waited for the lifecycle lock, while the API takes the lock before the row, so the two could deadlock. Fix: `app.payroll_lifecycle_statement_lock`, a BEFORE UPDATE statement trigger on `payroll_runs` and `payroll_run_unlocks`, takes the lock for a bound session before any row is locked. Test: `two-connection.sh` "one lock order"; with the statement trigger disabled (mutation run), PostgreSQL reported `deadlock detected`. Owner sessions without a binding (migrations, test fixtures) are not locked by it.
- **No findings** on direct transitions, maker-checker, definer functions, policies and grants, the paid, advice and release rules, the tax-year boundary, the handlers' audit and response shape, or the web states and accessibility.

## IMP-099: Statutory follow-ups from the research of 2026-12-14 (PAY-005, HR-009)

Source: `STATUTORY_RESEARCH_2026-12-14.md`. Every value stays a provisional default (AGENTS.md); no compliance is claimed.

**Specification**

1. **Gujarat (`GJ`).** From 1 April 2022, nil up to ₹12,000 a month and ₹200 above. Tagged primary, read on the Commercial Tax site. Not built: the Act's exemptions (its text could not be read) and Explanation II's proportionate tax for someone who leaves mid-month.
2. **West Bengal (`WB`).** From 1 October 2026: nil up to ₹20,000; ₹100 up to ₹30,000; ₹140 up to ₹50,000; ₹170 up to ₹1,00,000; ₹208 above. Tagged conflict: the notification number is cited as both 1407-F.T. and 1607-F.T., and the Schedule was read only on an unofficial host. Earlier schedules were not researched, so a West Bengal run for a period before October 2026 is refused as not configured rather than taxed at an invented rate. The section 26 exemptions are not offered.
3. **Chennai.** The source becomes the official GCC page (primary) and the conflict is cleared.
4. **Telangana.** The source becomes the official First Schedule (primary).
5. **Exemptions by age.** Maharashtra (s.27A) and Karnataka (s.3(2) proviso) exempt persons aged 65 or over. The age is counted from the recorded date of birth on the last day of the period. With no date of birth recorded, nobody is exempt by age.
6. **Exemptions by class.** Three classes are offered:
   - `armed_forces`: Maharashtra.
   - `disability` (a benchmark disability, 40% or more): Maharashtra and Telangana (entry 39).
   - `disability_guardian` (parent or guardian of a child with a benchmark disability): Maharashtra.

   A class exempts only where the state's version lists it. Maharashtra's other classes (textile badli workers, MPKBY agents, CRPF and BSF) are not offered.
7. **Storing the class.** Disability is sensitive personal data, so the class is kept in its own table, `employee_pt_exemptions`, with the same scope and permissions as the PAN (`employees.bank.view` and `employees.bank.manage`). It is set in the Statutory IDs card. The audit (`employee.pt_exemption_set`) records that it changed, never the class. Payroll reads it through `app.payroll_employee_pt_classes`, which needs a payroll permission over the whole company. The UI asks for the certificate to be kept on file; the product stores no certificate.
8. **Salary TDS without a PAN.** The source becomes s.397(2)(b)(i) of the Income-tax Act 2025 and Rule 162(3)(c). Two points rest only on the 1961-Act circular: nil below the taxable limit, and no cess at 20%. The tag becomes conflict, with the alternative that 20% may apply below the limit.
9. **Owner decisions recorded, not built:**
   - Aadhaar quoted in place of a PAN (s.262(7)) is treated as no PAN. Storing Aadhaar is avoided.
   - Gender "other" and "not recorded" follow the general table (IMP-097).
   - Odisha's PT was repealed from 1 April 2026 and is not added.

### IMP-099 review, 2026-12-14

- **Independent review:** Codex CLI, `codex exec -s read-only`. Codex did not run tests.
- **Finding (medium, fixed): Gujarat's scope.** The schedule read is the State's. The research notes that municipal corporations collect in their own areas, and that they use the same table was not verified, so offering "Gujarat" without saying so overstated the check.
  - Fix: Settings shows the scope under the field when Gujarat is chosen, and the dates when West Bengal is chosen (`aria-describedby`). The sources document and the defaults say the same.
  - Test: `setup.test.tsx`, "states the scope of the Gujarat and West Bengal tables", run red then green.
  - Restricting the table to particular locations needs branch-level PT, which is not built; it is recorded in KL-101.
- **No findings** on tenant isolation, row-level security, grants, the definer function's gate, cross-company reads, the audit, the bands, the age cut-off, the per-state classes, West Bengal's refusal before October 2026, off-cycle callers (they load the class through `loadInputs`), compliance claims, or the UI states and accessibility.

## IMP-100: Payslip PDF (PAY-008)

The design's payslip page has "Download PDF", with the toast "Payslip_<month>.pdf · password is your PAN in capitals". The IMP-080 decision held the PDF back for the NFP-06 privacy review.

**Default taken** (owner message "for decisions go with defaults please"; recorded in BUSINESS_RULE_DECISIONS):
- The PDF is generated without a password. The employee downloads it only from their own signed-in session, under the same access as the payslip page.
- The PAN is shown masked, as on the page.
- A PAN password makes the PAN a shared secret (NFP-06), and it protects only a file sent outside the session. Emailing payslips is not built, so NFP-06 stays open for that case.

**Specification**

1. `GET /me/payslips/{lineId}/pdf` answers `application/pdf`:
   - The same access as `GET /me/payslips/{lineId}`: the caller's own line, in a run marked paid. Anything else gets 404.
   - `Content-Disposition: attachment` with the file name `Payslip_<YYYY-MM>.pdf`, or `Payslip_<YYYY-MM>_<kind>.pdf` for an off-cycle run.
   - `Cache-Control: no-store`.
2. The content mirrors the page:
   - Company name; title ("Payslip for November 2026", or the off-cycle run's name); pay date; the "On hold" note.
   - Employee, employee code, PAN (masked) or "Not furnished", branch, and days paid with loss of pay.
   - The earnings and deductions tables with their totals, net pay, the employer contributions that are not zero, and taxable pay with the projected taxable salary for the year.
   - A footer with the generation date. Amounts in Indian grouping, prefixed "Rs" (the standard PDF fonts have no rupee sign).
3. The writer is a small PDF 1.4 writer using only Go's standard library (no new dependency): A4 pages, the standard Helvetica fonts in WinAnsi encoding, text and rules.
   - Characters outside WinAnsi print as "?". This is a known limitation, for example for names in Indian scripts. Embedding a Unicode font needs a font file and a subsetter.
   - Output is deterministic for the same input and date.
4. Web: a "Download PDF" button beside Print. It fetches the file with the session and saves it, shows an error notice on failure, and is disabled while it works.
5. Not built: PDFs for payroll staff of any employee's line, bulk PDFs, email delivery, and the PAN password.

**Review (IMP-100).** Codex read-only review of the uncommitted change on 2026-12-14 (access control, tenant isolation, PDF syntax and escaping, data in the PDF, headers, frontend blob handling and accessibility): no concrete findings. It noted that the endpoint reuses the own-employee and paid-run lookup, the PAN is masked in the query, and the file name is sanitised before it reaches `Content-Disposition`.


## IMP-101: Warning when payroll inputs change after computing (PAY-005)

A computed run is a snapshot. Its own inputs (one-time pay, loss of pay entered by hand, holds) already return it to draft. Unpaid leave, arrears paid elsewhere and an earlier run's unlock are checked at approval (IMP-093, IMP-095, IMP-098). Everything else a computation reads can change unseen, and KL-101 records that a monthly run computed before a same-month off-cycle run was approved gives no warning.

**Specification**

1. **Fingerprints at compute.** Migration 00043 adds `payroll_runs.input_marks` (a JSON object) and the SECURITY DEFINER function `app.payroll_input_marks(run)`. The function gives a SHA-256 per input category of what the computation reads. Computing a run takes it before reading any input and stores it with the lines. The categories:
   - `people`: who is in the run (a monthly run: everyone employed in the month; an off-cycle run: the people with one-time pay) and their joining, exit and birth dates and gender.
   - `salaries`: their revisions in force by the month's end, and the revisions' lines with the salary components they use.
   - `leave`: approved unpaid leave in the month.
   - `bank`: who has a primary bank account.
   - `tax_ids`: the PAN's last five characters and status, and the PT exemption class.
   - `earlier_pay`: which runs of the tax year are approved or paid (what the tax projection reads).
   - `settings`: the payroll settings used.

   Arrears have no category of their own: a back-dated revision changes `salaries`, and arrears paid elsewhere change `earlier_pay` (and keep their own check at approval).
2. **Who may ask.** The function answers only to a bound user with a payroll-runs permission (view, manage or approve) over the whole company, for a run of the caller's company; anyone else gets NULL. It answers fingerprints, never values. It is a definer so the answer does not depend on who asks: a viewer or approver cannot read salaries, bank accounts or PANs, but is told that they changed.
3. **Compared on reading.** The run detail answers `inputsChanged`, the categories whose fingerprint differs from the function's answer now. It is answered for a computed run only and is empty otherwise, including for runs computed before 00043, which have no fingerprints. Nothing is written.
4. **Warning.** The run page's Review banner on a computed run with changes reads "Inputs changed since this run was computed. Changed: salaries, bank accounts. Compute again before approving." The header's "Compute again" button does it. Approval is disabled with the reason.
5. **Approval refuses.** A run whose inputs changed gets 409 `inputs_changed`, after the existing leave, arrears and unlock checks. This is stricter than a warning alone: approving pay on outdated inputs is what the warning exists to prevent, and leave and arrears already refuse the same way (default; recorded in BUSINESS_RULE_DECISIONS).
6. **Design.** The design has no stale-run state, so the warning reuses the Review banner's warning tone (IMP-074 conflict log: none).

**Design change during the unit.** The first build regathered the inputs in the API and hashed them there. The integration test showed that a payroll viewer cannot read the payroll settings (the request was refused with `no_settings`) nor salaries, so the answer depended on who asked. The fingerprints moved into the definer function above, and the API-side gathering was removed.

**Review (IMP-101).** Codex read-only review on 2026-12-14. Three findings, each assessed:
1. *High: an input changing during a computation could be fingerprinted as used.* Fixed: the fingerprints are taken before any input is read, so such a change shows as changed. No race test; this follows from statement order under READ COMMITTED.
2. *High: a change committing between approval's check and its update escapes the refusal.* Accepted and recorded in KL-101. Closing it needs a lock taken by every input write (salaries, bank, PAN, settings, employees). Unpaid leave already has one (IMP-095), and the others are rarely written during an approval. Recorded for the owner, not fixed.
3. *Medium: any salary component change gave a false "salaries changed".* Fixed: only the components used by the people's salary lines are fingerprinted; the API test adds an unused component and expects no change.

The review found the definer function's tenant and permission checks present, and no fingerprint disclosure: the API returns category names only.

## IMP-102: Payroll reports page (PAY-010)

PAY-010 asks for payroll reports that match the run totals. The salary register is built (IMP-087) but can only be downloaded from a run's page. The design export's `PayrollReports.dc.html` has a Payroll reports page with six tabs: Salary register, Cost by department, Salary structure, Tax declarations, Year to date and Gratuity liability. This unit builds four of them. Tax declarations wait for the declarations module (not built). Gratuity liability is IMP-103, once its statutory basis is researched (BR-GRT-001).

**Specification**

1. **Page.** `/payroll/reports`, linked from the payroll navigation, for people who may read payroll runs or salaries. Each tab shows only when its permission allows. The tabs follow the design: a title and description, KPI tiles, the report's table, and a CSV export of the table.
2. **Salary register** (`payroll.runs.view`, `manage` or `approve`). A month picker lists approved or paid runs, monthly and off-cycle. The table and CSV reuse the existing register endpoint, and the export keeps the check that its lines add up to the run's totals. KPIs: employees, gross, deductions, net pay.
3. **Cost by department** (`GET /payroll/reports/department-cost?period=YYYY-MM`, same permissions). All approved or paid runs of the month, monthly and off-cycle, grouped by each employee's department in force on the month's last day ("No department" when none). Per department: headcount (distinct people with pay), gross, employer PF (EPF, EPS, EDLI and PF admin), other employer contributions (ESI and LWF), and cost (gross plus employer contributions). Totals are the sums of the runs' totals, which the tests check. KPIs: monthly cost, biggest department and its share, average cost per person, number of departments. Audited as `payroll_report.department_cost_viewed`.
4. **Salary structure** (`GET /payroll/reports/salary-structure`, `payroll.salary.view`, `payroll.salary.manage` or `payroll.settings.manage`). Employees not exited on the day asked, with the revision in force that day: department, branch, effective date, annual CTC, each line's monthly amount, and monthly gross (the earnings lines' sum). KPIs: people, average annual CTC, revisions effective this tax year, and Basic's share of gross. Audited as `payroll_report.salary_structure_viewed`.
5. **Year to date** (`GET /payroll/reports/year-to-date?employeeId=&taxYear=2026`, run-read permissions). One employee's approved or paid runs in the tax year (April to March), month by month: each earning and deduction item, gross, deductions, net and TDS. Monthly and off-cycle runs of a month add together. KPIs: gross so far, tax deducted, net paid, employee PF. The employee picker lists people with a line in the year. Audited as `payroll_report.year_to_date_viewed`.
6. **Exports.** CSV only. Excel and PDF wait (KL-101); the design offers all three.
7. **Design deviations (IMP-074 log).**
   - The design's donut and bar insight panels are shown as share meters in the department table, with no separate charts.
   - Tax declarations and Gratuity liability are absent until built.
   - The design's "Meets the labour-code wage rule" KPI is not shown: no rule is claimed.

**As built (2026-12-14)**

- **API.** `GET /payroll/reports/department-cost`, `/salary-structure`, `/year-to-date` and `/year-to-date/employees` live in `apps/api/internal/payroll/reports.go`. They read the runs' lines, the salaries and the positions under the tables' row-level security, with no new definer function. Migration 00044 adds the three audit actions only. The department-cost read records the month in the audit details because the audit entity is a UUID. The structure and year-to-date reads record no entity and the employee, respectively. Lines whose problem is `no_salary` are left out, as the run totals leave them out.
- **Contract.** The rows are named schemas (`DepartmentCostRow`, `ReportDepartment`, `SalaryStructureRow`, `YearToDateMonth`), so the generated Go types are not anonymous structs.
- **Web.** `/payroll/reports` (`features/payroll/payroll-reports.tsx`, pure builders in `report-logic.ts`). Tabs are an ARIA tablist with arrow, Home and End keys. Every tab has loading, empty, error with retry, and success states. The navigation item "Payroll reports" uses the design's `TrendingUp` icon (nav-icons.csv). The salary-structure tab shows for the salary codes only: the API also lets `payroll.settings.manage` in, but `employee_salaries` row-level security hides salaries from it, so the tab would always be empty.
- **KPIs, changed from the specification.** Cost by department shows monthly cost, gross pay, employer contributions and the biggest department with its share. Salary structure shows people, annual CTC in total and on average, and monthly gross in total. Year to date shows gross, deductions, net and income tax so far. The specification's "revisions effective this tax year", "Basic's share of gross", "average cost per person", "number of departments" and "employee PF" tiles were dropped. Each is a figure the report does not answer directly, and the four tiles per tab follow the design's layout.
- **Sums in the browser.** Only a year-to-date row's total, a CTC total or average, and a structure column's zero for a component someone lacks are added in the browser, in whole paise. Every other figure is the API's.
- **Review (Codex, read-only, 2026-12-14).** Two medium findings, both fixed test-first:
  1. After the month or employee changed, the last report stayed on screen and exportable until the new one arrived. Now a loaded report counts only for the selection it was asked for (`forSelection`); test "never shows or exports the last month's figures while the chosen month loads".
  2. The position lookups ignored `effective_to`, so an ended position could still name someone's department. Both queries now require the position to be in force on the day. `TestPayrollReports` gives Pavithra a Finance position that ended on 1 October 2026.

  No tenant-isolation, permission, audit, sum, tax-year or CSV-injection issue was found.

## IMP-103: Gratuity liability report (PAY-010, BR-GRT-001)

The design's Payroll reports page has a Gratuity liability tab. The statutory basis was researched on 2026-12-14 (`STATUTORY_RESEARCH_2026-12-14_GRATUITY.md`). Gratuity now falls under the Code on Social Security, 2020, Chapter V, in force from 21 November 2025. The Payment of Gratuity Act, 1972 is repealed. Every value below is a provisional default with its source (owner decision, 2026-12-12). No compliance is claimed. BR-GRT-001 stays open until the owner answers the research's six questions.

**Specification**

1. **Statutory engine.** `GratuityRule` gains a payable `Ceiling`: ₹20,00,000, from S.O. 1420(E) of 29 March 2018, carried over by s.164(2)(a) of the Code. The gazette original was not read, so the tag is secondary. The amount is the formula's result capped at the ceiling. The rule's source text cites s.53(1) to (3) of the Code (primary) and Rule 33(1)(a) of the central rules (G.S.R. 344(E), 8 May 2026) for the one-year fixed-term minimum. The formula itself is unchanged: last monthly wages × 15 / 26 × completed years, with a part year over six months counted as a year. The tax-free cap stays.
2. **Wages.** Last monthly wages are the s.2(88) wages of the salary revision in force on the day asked. These are the components classed `wages`, with the `excluded` components above the settings' share added back, through `statutory.CodeWages`, as PF wages already do. Loss of pay is not considered: the rate of wages, not the month's pay.
3. **Report.** `GET /payroll/reports/gratuity?asOf=YYYY-MM-DD`. The date is optional and defaults to the company's today. The permissions are the salary readers' (`payroll.salary.view` or `manage`), because the report shows wages. It covers employees employed on that day who have a salary in force then. Each row gives:
   - joining date, and service in completed years and months;
   - last monthly wages;
   - years counted;
   - **accrued liability**: the formula on years counted, regardless of the five-year minimum and capped at the ceiling, as if everyone were paid pro rata;
   - **payable if they resigned that day**: nil below five years, otherwise the capped formula.
   
   Totals and the rule's version and source are in the answer. The read is audited as `payroll_report.gratuity_viewed`.
4. **Fixed term.** Employees carry no fixed-term flag, so everyone is treated as permanent: five years before gratuity is payable on resignation. Recorded as a limitation.
5. **Web.** A "Gratuity liability" tab after Year to date, for salary readers. It has a date picker ("As of"); KPIs for accrued liability, payable on resignation, people past five years, and the ceiling in use; the table; a CSV export; and a note naming the basis as a provisional default and not an actuarial valuation (Ind AS 19 or AS 15 not done).
6. **Records.** A BR-GRT-001 business-rule row with the provisional values and the six owner questions. `PAYROLL_STATUTORY_SOURCES.md` §6: the formula row moves from tag K to P, with the ceiling row added as S. The matrix PAY-010 row and KL-101 are updated.
7. **Contract gate.** "gratuity" leaves the contract checker's reserved path segments (`check-contract.mjs`), as payroll did on 2026-12-12. This is the same owner decision: statutory values built as provisional, versioned defaults with their source. The other reserved modules stay reserved.

**As built (2026-12-14)**

- **Engine.** `GratuityRule.Ceiling` and `Rules.GratuityRuleOn` were added. `GratuityResult` gains `Formula` (uncapped) and `Accrued` (capped, whatever the service); `Amount` is `Accrued` once the minimum service is met. The default's source is the research and its tag is now secondary, because of the ceiling.
- **Correction to item 2.** The excluded-pay share is not a setting. It is the engine's constant 50% (`payrun.ExcludedShare`, exported for this unit), the same one PF wages use.
- **API.** `apps/api/internal/payroll/gratuity.go`. Service is counted by `statutory.CompletedService` (see the review below), and wages from the revision's earning lines by wage class. Permission is `needSalaryRead`, the salary codes only, because the report shows wages. Migration 00045 adds the audit action.
- **Web.** A "Gratuity liability" tab for salary readers, with an "As of" date, the basis written above the figures, "Under 5 years" in place of a nil payable, and a CSV export.
- **Found in this unit.** A PowerShell edit in IMP-102 had replaced the real-API test's total-row assertion for cost by department instead of adding a line beside it. The assertion is restored here, next to the Engineering-row check.
- **Codex review (read-only, 2026-12-14).** Four findings, each assessed:
  1. *Inactive earning components count towards gratuity wages* (high). **Rejected.** A component made inactive cannot be added to a new salary, but lines already on a salary stay in force and payroll runs pay them (`arrears.go` reads the lines without an active filter). Gratuity follows the wages actually drawn, so filtering here would make the report disagree with the payslips.
  2. *PostgreSQL `age()` can miscount service at month ends* (medium). **Fixed test-first.** Service is now `statutory.CompletedService(joined, asOf)`: a month is completed when its day of the month is reached, the same rule `AgeOn` uses for years, so service from 31 January completes a month on 1 March and from 29 February on 1 March in other years. The unit test (11 cases: month ends, leap days, the anniversary and the day before it, a future joining date) failed first. The integration test gains a day-short-of-five-years case (4 y 11 m: counted 5, nil payable) and a five-years-to-the-day case (payable), plus the default day.
  3. *The As of field is uncontrolled* (medium). **Fixed test-first.** The field is controlled and follows the company's today until someone picks a day; a Vitest case re-rendering with a new today failed first.
  4. *The default day reads `tenants` without the tenant* (low). **Fixed.** The query now selects `WHERE id = $1` with the request's tenant. RLS already limited it to one row; this makes the guarantee local.
  Gates after the fixes: payroll Go packages (integration) ok; payroll-reports Vitest 9 passed; tsc and lint clean.

## IMP-104: Payroll demo data (PAY-001 to PAY-010, demo)

The local demo (`pnpm demo`, `apitest.SeedDemo`) has every module's data except payroll, so payroll pages open empty for manual acceptance testing. This unit gives the demo company coherent, fictional payroll, made through the API so that every figure comes from the engine (no hand-written results).

1. **Who.** Asha A (the demo's administrator) runs payroll: settings, salaries and runs (`payroll.settings.manage`, `payroll.salary.manage`, `payroll.runs.view`, `payroll.runs.manage`). Lakshmi Sundaram (ATS-000108, Accountant) gets a sign-in with `payroll.runs.view` and `payroll.runs.approve`, as the maker-checker approver.
2. **Settings.** Pay day 30, calendar days, PF and ESI on, professional tax `TN-CHENNAI` (the head office), labour welfare fund `TN`, new regime by default. All are the engine's provisional defaults; nothing is claimed compliant.
3. **Components and structure.** Basic (wages), House rent allowance and Special allowance (excluded), as the tests use; the structure "Standard": Basic 40% of CTC, HRA 50% of Basic, Special the balance.
4. **Salaries.** All thirteen demo people get an illustrative annual CTC (from Rs 2,16,000 for the intern, ESI-covered, to Rs 30,00,000), in force from 1 April 2026 or their joining date if later. Each gets a fictional primary bank account (IFSC `DEMO0000001`, which no bank uses) sealed as the API seals one, and a fictional PAN sealed the same way, except Nithya Raman (ATS-000111), whose missing PAN shows the no-PAN flag.
5. **Runs.** October and November 2026 are computed by Asha, approved by Lakshmi and marked paid, so payslips, the register, reports and year to date have two months. December 2026 is computed and waits for approval: Lakshmi's inbox has work and the page shows a draft month.
6. **Tests.** `TestSeedDemoPayroll` (written first, RED): three runs (December computed, November and October paid); Asha sees two payslips; Lakshmi can approve December; the November department costs add up to the run's totals; the gratuity report lists every demo person; Nithya's line is flagged for no PAN. `TestSeedDemo` keeps passing.
7. **Records.** `docs/development/DEMO_DATA.md` and `LOCAL_DEMO.md` gain the payroll section and Lakshmi's sign-in; the demo banner in `scripts/demo.mjs` names her.
**As built (2026-12-15)**

- `apps/api/internal/apitest/seed_payroll.go`, `seedDemoPayroll`, called at the end of `SeedDemo`. Everything after the bank accounts and PANs goes through the API, as Asha, Priya and Lakshmi.
- **Change to item 1.** Asha cannot record her own salary (the API refuses it, as it should), so Priya Venkatesh, the HR manager, gets `payroll.salary.manage` and records Asha's. Lakshmi approves runs that include her own pay, as the payroll person does in the tests; the maker-checker rule is about who computed the run.
- **DRY.** The bank-account and PAN sealing moved into `Env.sealAccount` and `Env.sealPAN`, which the browser seed's Kavin and Nila now use too. An account's seal is bound to its row id, so the helper returns the id the row must use.
- **Tests.** `TestSeedDemoPayroll` failed first (403: Asha had no payroll access) and now passes with `TestSeedDemo`. December's approval by Lakshmi works, and Nithya's line carries the no-PAN flag without blocking approval.
- **Docs.** The `LOCAL_DEMO.md` Payroll section and the demo banner's Lakshmi line.- **Codex review (read-only, 2026-12-15).** One finding: the December no-PAN check counted one `no_pan` and looked for Nithya's code separately, so it could pass with the flag on someone else. **Fixed:** the test now decodes the thirteen lines and requires the flag on Nithya's line and on no other. Codex found no sealing mismatch with the API, no risk to the browser seed, no real-looking personal or bank data, and no sign-in-limit risk.

## IMP-105: Tax declarations, API and database (TAX-001, TAX-003, PAY-012; BR-TAX-001, BR-TAX-002)

The design's employee Declaration tab (09-01, `DESIGN_SPEC_TAX_DECLARATIONS.md`) and payroll's list (09-02) need an API. This unit builds it and makes payroll runs use what employees submit. The screens are IMP-106 and the reports tab IMP-107. Proofs (TAX-002, 09-03, 09-04) wait for private object storage. Every limit is the engine's provisional default (owner decision, 2026-12-12); nothing is claimed compliant.

1. **Data.** Migration 00046:
   - **`tax_declarations`.** One row per employee and tax year: the working copy, with typed columns, every amount `numeric(12,2) >= 0`.
     - The regime, `new` or `old`.
     - The thirteen 80C items of the design. Provident Fund is not one of them: it is counted from payroll.
     - 80DD, 80DDB, 80E and 80G.
     - Monthly rent, metro city and landlord name.
     - Home-loan interest and lender.
     - Savings interest, fixed-deposit interest, rental income and other income.
     - The previous employer: a flag, income, PF, PT and tax deducted.
     - The status, `draft` or `submitted`; `updated_at`; `submitted_at`.
   - **`tax_declaration_submissions`.** An append-only copy made on each submit. Runs read the latest one.
   - **`tax_declaration_windows`.** Per company and tax year: `opens_on`, `closes_on` and `proofs_due`, set by `payroll.settings.manage` holders.
   - **Access.**
     - **Employees:** RLS lets an employee read and write only their own row, through `app.current_employee_id()` or its equivalent.
     - **Payroll readers:** payroll salary and run readers read every row.
     - **Writes after the window closes:** only payroll managers (`payroll.salary.manage`) may write once the window has closed, and only with a reason. The reason is kept in an append-only `tax_declaration_changes` row.
     - **Audit actions:** `tax_declaration.saved`, `.submitted`, `.changed_by_payroll` and `tax_declaration_window.set`.
2. **Window (TAX-003, default).** With no window set for the tax year, declarations are open. Once a window exists, an employee's save or submit outside `[opens_on, closes_on]` in the company's timezone is refused with 409 `window_closed`.
3. **API.**
   - `GET/PUT /me/tax-declaration?taxYear=` returns or saves the working copy. Saving sets the status to draft. The default is the current tax year, and the response carries the window.
   - `POST /me/tax-declaration/submit`.
   - `GET /me/tax-declaration/estimate?taxYear=` gives the year's tax under both regimes, from the salary in force (monthly earnings × 12) and the working copy, through the engine. It also returns the HRA exemption's three figures, the 80C total used, and which regime is lower.
   - `GET /payroll/tax-declarations?taxYear=` lists everyone on payroll with regime, declared total, status and updated date, plus counts by regime and status.
   - `GET /payroll/tax-declarations/{employeeId}?taxYear=`.
   - `PUT /payroll/tax-declarations/{employeeId}?taxYear=` with a reason, for payroll managers, never for their own declaration.
   - `PUT /payroll/tax-declaration-windows/{taxYear}`.
4. **Runs (TDS).** A run uses each employee's latest submission for the tax year: its regime (otherwise the company default) and, under the old regime, these deductions:
   - **80C.** The declared items plus Provident Fund (employee EPF so far this year, this month's, and this month's again for each month left), capped at the engine's 80C limit.
   - **Home-loan interest.** Capped at the engine's limit.
   - **HRA exemption.** From annual rent, the year's HRA and Basic, and the metro flag, via `statutory.HRAExemption`.
   - **Other income.** Added to taxable income under both regimes.
   - **Previous employer.** Their income is added to taxable income, their tax to the tax already deducted, and their PF to 80C.
   - **Not applied yet.** 80DD, 80DDB, 80E, 80G, 80TTA and the professional-tax deduction are stored and shown but not deducted. Their limits under the Income-tax Act, 2025 are not researched (BR-TAX-001, BR-TAX-002). Leaving them out over-deducts rather than under-deducts. Recorded in KL-104.
   - Declarations are a payroll input category in `input_marks`, so a change after computing warns (IMP-101).
5. **Tests first.**
   - Engine unit tests: other income, previous-employer TDS, PF in 80C.
   - Integration tests:
     - own-only access, and payroll reads all;
     - the window lock and payroll's edit with a reason;
     - submit snapshots, and the run uses the submitted old regime with 80C and HRA, giving a lower TDS than the new regime;
     - editing after submit does not change the run until the next submit;
     - audit;
     - tenant isolation.
   - Database tests: RLS, append-only, constraints.
6. **Records.** BUSINESS_RULE_DECISIONS gets a "Tax declarations (IMP-105)" row covering the window default, the deductions applied and those left out. Also KL-104, the matrix rows TAX-001, TAX-003 and PAY-012, the test evidence, and the handoff.

### IMP-105 as built

- **Database (00046).** As specified, with these choices:
  - The employee's window check reads the company's day from `tenants` directly, because `app.company_today` is not granted to `acube_app`.
  - A write by anyone but the employee needs a `tax_declaration_changes` row by the same person in the same transaction; the trigger checks `created_at = now()`.
  - Submissions are copied by a definer trigger; inserts by `acube_app` are refused.
  - Readers are salary readers and run managers (`app.bound_user_reads_declarations()`); computing a run reads submissions.
  - `app.payroll_input_marks` gains a `declarations` fingerprint: the tax year's submission ids for the run's people. A run computed before the category existed compares against the fingerprint of nothing, so it warns only when someone has since submitted.
- **Engine.** `TaxInput.OtherIncome` is added after the standard deduction (which stays on salary). `Rules.TaxRuleOn` gives the estimate its 80C limit.
- **Runs.** `payrun.Declaration` carries the submission. `yearTax` takes the regime from it and adds the earlier employer's salary to gross, other income, and, under the old regime, 80C (declared items, PF so far, this month's PF for this and each month left, and the earlier employer's PF), home-loan interest and the HRA exemption. The earlier employer's tax counts as deducted. Earlier PF (`YTD.EPF`) and the earlier months paid (`YTD.Months`) come from approved runs of the tax year.
- **HRA months (deviation from item 4).** The exemption is worked on the months the projection holds (earlier months paid, this month and the rest), not the year from April or from joining. Otherwise a company that starts payroll mid-year would exempt HRA that is not in the projected salary. Basic is the wages-class components; HRA is the component coded `HRA`.
- **Off-cycle runs** compute the payment's tax as the difference between two computations on the same declaration, without projecting PF.
- **API.**
  - Contract: `previousEmployer.salary` is named `salary`, not `income`, because the contract checker keeps `income` for billing.
  - `tax-declarations` leaves the reserved path segments, with a comment, as gratuity did.
  - The window path declares 404 by the contract rules and has no case that returns it.
  - The estimate's Provident Fund comes from the employee's paid payslips, the last month's carried to March, because an employee cannot read the payroll settings.
  - A declaration not started shows the new regime.
- **Tests.**
  - **RED:** the engine test (`OtherIncome` unknown), the payrun tests (`Declaration` and `YTD.EPF` unknown), and the integration tests (404 from the unserved stubs) all failed first.
  - **Written after the code:** `TestDeclarationHRAExemptionCoversProjectedMonths` and the two new `TestChangedInputs` cases. They would fail on the earlier code: the HRA test gives ₹15,080 only with five months, and the marks cases need `emptyMark`.
  - **Not done:** the spec's "lower TDS than the new regime" check. The integration case has an earlier employer's salary, so the old regime's TDS is positive while the new regime's is nil before submitting. The check is that the run's TDS equals the engine's on the submitted declaration.
- **Codex review (read-only).** One finding, accepted: the window could open before 1 April, outside the tax year, because the database and the handler allowed days from 1 January. Both now require 1 April or later, with a database test (RED first) and an API case. The review found nothing else in security and tenancy, TDS, input marks, the Down migration or the SQL.

## IMP-106: Tax declaration screens (TAX-001, TAX-003, PAY-012)

The design's employee Declaration tab (09-01) and payroll's list (09-02), on the IMP-105 API. The design extract and anchors are in `DESIGN_SPEC_TAX_DECLARATIONS.md`; the design export stays the source of truth.

1. **Employee: `/me/payroll`.** The page gains the design's tabs. Built: Payslips (today's content) and Declaration (`?tab=decl`). Not drawn yet: Salary, YTD, Proofs, Tax statement, Form 16 and Advance (KL-101, KL-104).
   - **Tax regime card.** Two radio cards with the estimate's tax for the year, a "Lower tax" chip on the cheaper one and the savings note, plus "Save regime". Saving puts the whole working copy with the new regime.
   - **The PF contribution card is not built.** Voluntary PF is a separate unit.
   - **New-regime banner,** as designed.
   - **The Form 124 card.**
     - A six-step stepper: 80C with the meter and the read-only Provident Fund row from the estimate; other deductions; house rent with the HRA aside from the estimate; home loan; other income with its total; previous employer with its switch.
     - A sticky footer with Total declared, Estimated tax, Previous, Next and "Save declaration".
   - **Additions (TAX-001, TAX-003), in the kit's patterns:**
     - a status line: Not started, Draft saved {date}, or Submitted {date};
     - a "Submit to payroll" button, so runs use the declaration from the next computation; it confirms that later edits need another submit;
     - the window: opens and closes, read-only when closed, with "Ask payroll to change it";
     - "Proofs are due by {date}" when a window is set.
   - **States:**
     - loading, error and retry;
     - no employee record;
     - no salary, where the estimate is unavailable and the form still works;
     - window closed;
     - 422 field errors on the field.
   - **Layout and theme:** mobile below 700px (one column, label and a 140px input), tablet and desktop, light and dark.
2. **Payroll: `/payroll/declarations`.** In the payroll menu, for salary readers.
   - **Header:** "Tax declarations" with the tax year.
   - **KPIs:** Employees, New regime, Old regime, Submitted, and Window (closes {date} or "No window").
   - **Table:** status tabs All, Submitted, Draft and Not started; search; the regime filter; columns Employee, Regime, Declared, Status and Updated.
   - **Row sheet:** a 480px right sheet with the declaration read-only, previous/next and Esc.
   - **"Change declaration".** For salary managers, not on their own row: the same form, in the sheet, with a required reason and "Submit for payroll" checked by default.
   - **"Set window"** (payroll settings): opens, closes and proofs due.
   - **Not drawn:** proofs columns, review decisions, "Remind pending" and "Export for TDS". These wait for proofs (TAX-002) and email.
3. **Tests first:** component tests against the fake API, then the real-API journey (an employee saves and submits; payroll sees it and changes it with a reason), then the design check at 1440, 1024 and 390 in both themes.

### IMP-106 as built

- **Employee tab** (`features/payroll/declaration.tsx`, `/me/payroll?tab=decl`). The page gains `TabLinks` (Payslips, Declaration). `MyDeclaration` loads the declaration, then `DeclarationForm` keeps a working copy and the estimate (`GET /me/tax-declaration/estimate`), which it reloads after each save.
  - **Regime card.** The estimate's two taxes, the "Lower tax" chip from `lower`, and the savings note. "Save regime" sends the last saved values with the chosen regime, so unsaved amounts stay unsaved, and is disabled while the regime is unchanged.
  - **Form 124.** The six steps, their subtexts and the design's texts. The 80C meter uses the typed amounts plus the estimate's Provident Fund (read-only, locked; "From payslips" without an estimate). The HRA aside shows the estimate's figures, which are worked from the saved declaration, and says so.
  - **Amounts.** Whole rupees in number inputs, sent as `"N.00"`. Sums are BigInt paise; the screen only adds what was typed, and the API computes every tax figure.
  - **Footer.** "Save declaration" and "Submit to payroll", which saves the working copy first and then submits. Outcomes are an inline `role="status"` or `role="alert"` line, since the kit has no toast. 422 `previous_employer` gets its words; 409 `window_closed` says the window is closed.
  - **States.** Status line (Not started, Draft saved {date}, Submitted {date}). "Proofs are due by {date}" when editable with a window. Read-only (fieldset disabled, no save or submit buttons, regime radios disabled) outside the window, with "closed on {date}. Ask payroll to change yours" or "open on {date}". No salary: no estimate, form still works. No employee record: an empty state.
- **Payroll list** (`features/payroll/declarations.tsx`, `/payroll/declarations`).
  - **Access.** The menu entry ("Tax declarations", icon ReceiptText) and the page follow the API's read rule: `payroll.salary.view`, `payroll.salary.manage` or `payroll.runs.manage` (computing reads submissions). "Change declaration" needs `payroll.salary.manage` and is never offered on one's own row (`session.employee.id`; the API refuses anyway). "Set window" needs `payroll.settings.manage`.
  - **Page.** Header with the tax year. Key figures: Employees, New regime, Old regime, Submitted to payroll (with draft and not-started counts), Declarations close (or "No window"). Five across from 1100px, three from 720px.
  - **Table.** Status tabs with counts, search by name or code, and the regime filter. The row header is a button named "{name} {code}, open declaration".
  - **Sheet.** A Radix dialog placed as a 480px right sheet: "n of N", previous and next buttons (Alt+Up/Down), Esc. The declaration is shown read-only, listing only declared amounts per section.
  - **Change.** The same `DeclarationSection` components in a compact, one-column mode with every section stacked (no HRA aside: the estimate is the employee's own). A Tax regime select, a required reason (3 or more characters after trimming, as the API) and "Submit for payroll" checked by default. A save reloads the list.
  - **Window.** "Set window" is a form dialog with three dates; 422 `order` and `tax_year` get their words.
- **DRY.** `Kpis` and `Kpi` are exported from `payroll-reports.tsx` (with an optional class). The section bodies are one component, used by both screens.
- **Design deviations, recorded.**
  - The top row of the employee tab is one column below 1100px, not the design's 760px. With the PF card not built, the regime card was squeezed at tablet width.
  - The list's statuses are this project's, not the design's proof states.
  - Change and window are additions (TAX-001, TAX-003).
- **Mock e2e fixture fix.** `e2e/mock-api.mjs` now answers a dated report (`asOf`) for the day asked. The gratuity tab's fixed 2026-12-14 stopped matching the default day on 2026-12-15 and the tab waited forever. This was a pre-existing date-dependent fixture, not a product fault.
- **Codex review (read-only), four findings, all accepted and fixed test-first** (the new assertions failed before the fix):
  1. **Unverified limits shown as guidance (P1).** The design's hints stated limits for 80DD, 80DDB, 80E, 80G and 80TTA, the ₹75,000 standard deduction, the ₹2,00,000 home-loan cap and the ₹1,00,000 landlord-PAN threshold. None is in the decision register for this Act, and the engine does not apply the first five (KL-104). Codex cited an official source with different 80DD limits.
     - The four Chapter VI-A rows now say "Recorded for payroll; not yet used in the estimate or TDS".
     - Savings interest says it is taxed in full for now.
     - Rental income asks for the taxable amount, without a percentage.
     - The new regime reads "Lower slab rates, few deductions".
     - The home loan says the estimate applies payroll's yearly limit.
     - The rent hint no longer states a threshold.
     - These are design-text deviations, recorded here.
  2. **"Total declared" read as everything entered.** It is now "Deductions declared" (80C, Chapter VI-A and home-loan interest, the API's `declared`); the list's column is "Deductions".
  3. **Estimate not marked provisional.** The regime card now says "Estimates use provisional rates and limits that payroll has not yet confirmed; they are a guide, not tax advice."
  4. **New-regime note overgeneralised.** It now says that only deductions and the HRA exemption don't reduce TDS, while other income and an earlier employer's figures still count.
- **Found while fixing.** The 80C meter now counts an earlier employer's PF, as the estimate does.

## IMP-107: Tax declarations report and demo declarations (TAX-001, PAY-010)

The design's Payroll reports tab "Tax declarations" (`PayrollReports.dc.html`, tab `itd`, L2327, L2380-2386), on what payroll runs use. This is the latest submission of the tax year per employee (IMP-105), not drafts.

1. **API.** `GET /payroll/reports/tax-declarations?taxYear=` (salary readers, as the other salary reports), audited as `payroll_report.tax_declarations_viewed` (migration 00047, the audit action only).
   - **Answer.**
     - The tax year and the provisional 80C limit (from the rules on the tax year's first day).
     - Counts: employees employed in the year, submitted, old regime and new regime, by the latest submission.
     - Totals over the old-regime rows: deductions declared (80C items, Chapter VI-A and home-loan interest, as the list's "declared") and the average 80C.
     - One row per employee whose latest submission is under the old regime: the 80C items declared, rent paid for the year (monthly × 12), 80DD, 80DDB, 80E, 80G, home-loan interest and when it was submitted, ordered by employee code.
   - **Employment.** People employed in the tax year only, like the list.
2. **Screen.** The tab sits between "Salary structure" and "Year to date", for salary readers, with the design's title and description: "Declared amounts for Tax Year {y}, old-regime employees. Verified amounts replace these after proof review." The description's second sentence is dropped while proofs are not built.
   - **Key figures:** Old-regime employees ("{n} chose the new regime"), Deductions declared ("Across these sections"), Average 80C ("Limit {cap}"), and Submitted ("{n} of {employees} employees"). The design's "Proofs verified" waits for TAX-002.
   - **Table:** the design's columns, less 80CCD(1B) NPS and 80D, which the declaration does not collect. Columns: Employee, 80C declared, Rent paid (HRA), 80DD, 80DDB, 80E, 80G and Home loan interest. Plus an empty state and a CSV export (`payroll-tax-declarations-{year}.csv`, with a total row).
   - **Not drawn yet:** the insight charts (mix by section, submissions by week), which the other report tabs don't have either.
3. **Demo data (IMP-104's `seedDemoPayroll`).** Through the API, with fictional figures:
   - a window for 2026-27;
   - old-regime submissions for some people, a new-regime submission, a draft, and the rest not started.
4. **Tests first:**
   - the integration test RED (404 from the stub), then the handler;
   - component tests for the tab, RED;
   - the demo seed test extended RED;
   - the real-API journey reads the tab after payroll's change (₹60,000 PPF).

### IMP-107 as built

- **API** (`declarations_report.go`). `GET /payroll/reports/tax-declarations` uses `needSalaryRead` and `taxYearOf`.
  - **Query.** One query: the latest submission per employee (`DISTINCT ON (employee_id) … ORDER BY employee_id, submitted_at DESC, id DESC`, as `addDeclarations`), left-joined to the employees employed in the year (`employedIn`, as the list). The join is on tenant and employee; RLS scopes both tables.
  - **Answer.** Counts by the submission's regime. Rows for the old regime: 80C items (`c80Sum`), rent × 12, Chapter VI-A, home loan, and "declared" (80C + VI-A + home loan, the list's figure). Totals in paise; the average 80C is truncated to the paisa.
  - **80C limit.** The rule on 1 April of the year (`TaxRuleOn`).
  - **Audit.** `payroll_report.tax_declarations_viewed` (migration 00047; `db/tests/16` lists it).
- **Tab** (`payroll-reports.tsx`, `DeclarationsReport`). Between Salary structure and Year to date, for salary readers.
  - A Tax year select (this year and last) and the description: "latest submission, as payroll runs use it; the 80C limit is a provisional default".
  - Key figures: Old-regime employees (with the new-regime count), Deductions declared, Average 80C (with the limit), Submitted ("n of m employees").
  - The table with "–" for nil amounts, and CSV `payroll-tax-declarations-{yyyy-yy}.csv` with a total row (`declarationsCsv`).
  - The report is shown only for the year chosen (`forSelection`).
- **Demo** (`seedDemoDeclarations`, called before any run is computed, so the runs use the declarations and December is not stale).
  - Asha (old regime: PPF, LIC, ELSS, metro rent, savings interest) and Lakshmi (new regime) submit their own; Priya keeps an old-regime draft.
  - The 2026-27 window is then set (1 April to 31 January, proofs 15 February). It comes after the self-submissions, so the seed works whatever the date.
  - Asha, as payroll, enters two paper declarations with a reason: d0101 (PPF, 80G, home loan) and d0103 (PPF, tuition, 80E, metro rent).
  - All fictional.
- **Tests first.** `TestTaxDeclarationsReport` (RED: 404 from the stub). The two tab tests and the salary reader's tab list (RED). `TestSeedDemoPayroll` (RED: no submissions). Then the real-API journey and the mock design check.
- **Allowlist.** `db/tests/16`'s list of audit actions gains the new action, as for IMP-103; not test-first, since the list follows the migration.
- **Codex review** (read-only, `codex exec -s read-only`, 2026-12-15): no actionable findings. It checked the latest-submission ordering against the runs, the employment filter, counts and totals from submitted snapshots, tenant scoping, salary-read access, auditing, and that a change of tax year never shows or exports the last year's figures.

## IMP-108: Loans and advances, API, database and payroll recovery (spec, 2026-12-15)

Requirements LOAN-001 and LOAN-002, plus LOAN-003's note only. The rules are the BR-LOAN-001 provisional defaults in `BUSINESS_RULE_DECISIONS.md` ("Loans and advances (IMP-108)"). The design is `DESIGN_SPEC_LOANS.md`; the screens are IMP-109.

**Rules (`internal/payroll/loanplan`, pure, test-first).**
- `Rule` is versioned (EffectiveFrom, Source) with:
  - advance: 2 to 6 months, limit one month's net pay;
  - loan: limit ₹3,00,000, one year of service, 2 to 24 months;
  - interest-free up to ₹20,000; 6% a year (600 BP) above;
  - share guideline 40%; perquisite threshold ₹20,000.
- `Plan(rule, kind, principal, months)` returns the instalment (rounded up to the rupee), the total interest, the total repayable and the end month.
  - Interest-free: the instalment is principal ÷ months.
  - Otherwise: EMI = P·r(1+r)^n/((1+r)^n−1), with r = rate/12 and exact rational maths. Interest = round(EMI·n − P) to the rupee; the instalment is the EMI rounded up to the rupee.
- `Due(loan, recovered, settle)`:
  - normally min(instalment, total − recovered);
  - when settling, the principal still owed: P − recovered × P ÷ total, rounded to the paisa, never above total − recovered.

**Database (migration 00048).**
- `employee_loans`:
  - identity: tenant, employee, number `LN-YYYY-NNN` (per company and year, under an advisory lock), kind `advance|loan`;
  - terms: principal, months, annual_rate_bp, instalment, total_repayable, purpose (3 to 300 characters), rule_from;
  - status `pending|approved|rejected|cancelled`;
  - requested_at and by; decided_at and by; decision_reason (required to reject); start_period (the month of approval); settle_requested_at, by and reason.
  - Who and when come from the session; terms never change after insert.
  - Only these moves: pending → approved, rejected or cancelled; approved → settle set once.
  - RLS:
    - the employee reads their own and inserts their own (pending only), and cancels their own pending loan;
    - salary readers (`salary.view`, `salary.manage`, `runs.manage`, as for declarations) read all;
    - `salary.manage` decides or settles anyone's but their own.
  - No delete.
- `payroll_run_loan_recoveries` (tenant, run, line, loan, amount > 0). Written with the lines and replaced with them on recompute. The table refers to the lines with ON DELETE CASCADE, the run's lines being deleted first.
- Audit actions:
  - `loan.requested`, `loan.cancelled`, `loan.approved`, `loan.rejected`, `loan.settlement_set`;
  - `loan.list_viewed` (payroll's list, audited as reports are).
- `app.payroll_input_marks` gains `loans`: the approved loans of the run's people, with their decision and settle times, and recoveries in other approved runs. An approval or settlement after computing makes the run stale.

**API (contract first).**
- Employee:
  - `GET /me/loans`: limits and eligibility (advance limit from the latest paid monthly payslip's net, loan limit, service, open loan of each kind), the rule (rate, thresholds, tenures), and their loans with recovered, outstanding, recoveries count and status (pending, active, closed, rejected, cancelled).
  - `GET /me/loans/quote?kind&amount&months`: the plan, and the share of net pay when known.
  - `POST /me/loans`: validates kind, tenure, limit, service and one at a time (409 `loan_open`, `not_eligible`; 422 for amounts and tenures).
  - `POST /me/loans/{id}/cancel`: pending only.
- Payroll:
  - `GET /payroll/loans`, salary readers, audited: KPIs (active, outstanding, recovered in the latest approved regular run, pending), requests (pending) and active loans with the end month.
  - `POST /payroll/loans/{id}/approve`.
  - `POST /payroll/loans/{id}/reject` (with a reason).
  - `POST /payroll/loans/{id}/settle` (with a reason; an active loan only).
  - All three need `salary.manage`, never one's own (403).
- Contract fix: `PayrollInputCategory` gains `loans`, and its `x-enum-varnames` gets the missing `InputDeclarations` (the generated `InputSettings` held "declarations").

**Runs.**
- `computeRegular` loads each person's approved loans whose start month is not after the period, minus recoveries in other approved or paid runs. `payrun.Employee.Loans` carries each loan's ID, kind and due amount.
- `payrun.Compute` then deducts after TDS: each loan's recovery is min(due, what is left of net pay), in loan-number order.
  - The items are `ADV` "Salary advance recovery" and `LOAN` "Loan recovery" (one per loan).
  - A shortfall flags the line `loan_short`.
  - Net pay is never negative because of a loan.
- `storeLines` writes the recoveries.
- A loan is closed once its approved recoveries reach the total.

**Tests first.**
- `loanplan` unit tests: the design's two worked examples, ₹30,000 over 3 months gives ₹10,000, and ₹1,00,000 over 12 months gives ₹8,607 with ₹3,280 interest; also the last-instalment and settlement cases.
- `payrun` unit tests: recovery after TDS, the cap at net and the flag.
- Database tests for RLS, transitions, append-only recoveries and tenant isolation.
- API integration tests: request, quote, limits, one at a time, approve, reject, cancel, settle, self-approval refused, tenant B, audit.
- Run integration: recovered in December, the outstanding balance falls, stale after approval, closed after the last instalment.

### IMP-108 as built

Differences from the spec:

- **The advance limit.** It is the net of the latest paid (disbursed) monthly payslip, not the latest approved one. An employee reads their own run lines only once they are paid, as payslips.
- **Balances.** Recovered, outstanding and "one at a time" use `app.employee_loan_recovered(loan)`, an owner-rights function (00048). It counts recoveries in approved or paid runs and answers only to the borrower and payroll readers.
  - The plain policy cannot do this, because an employee does not see an approved run before it is paid.
  - The recovery rows themselves are readable by the employee once the run is paid.
- **Request field.** The request and quote use `principal`, not `amount`: the contract checker reserves `amount`, `rate` and similar names for billing.
- **Contract checker.** "loans" leaves its reserved path segments, as "payroll" and "salary" did when built. The reserved-modules entry now lists only what is still blocked: the perquisite, a manager step and per-loan schedules (KL-105).
- **Contract enum.** `PayrollInputCategory` gains `loans`, and its missing `InputDeclarations` name is fixed. The generated `InputSettings` had held "declarations"; nothing used the constants.
- **Settling right after approval** is allowed: an approved loan with nothing recovered yet is active.
- **Database catalogue.** Three new functions (the catalogue fingerprint rose from 289 to 292):
  - `employee_loan_write` (definer trigger: numbering counts the company's loans);
  - `loan_recovery_check` (invoker trigger);
  - `employee_loan_recovered`.
- **Data dictionary.** It gains the "Loans and advances" group, both tables classed Sensitive.
- **Run page.** It names the new input "loans or advances approved or settled".

Tests:

- **RED first:**
  - `loanplan` (undefined) and `payrun` loans tests (undefined);
  - `db/tests/73` (42P01, no table);
  - `TestLoans` (404).
- **Tests corrected after RED** (test mistakes, not weakened checks; each was re-run):
  - `TestLoans`: the not-active settle case uses the rejected loan, and HR as the caller, because the loan is the payroll person's own.
  - `db/tests/73`: payroll's own loan is refused by the trigger (55000), because it is visible to them as theirs. The recovery insert privilege is checked per column.
- **Added after the code:** the three balance-function assertions in `db/tests/73`.

### IMP-108 Codex review (2026-12-15)

A read-only `codex exec` review made two findings. Both were assessed.

1. **"Later payroll runs reduce earlier recoveries" (rated high): not changed, assessed as not a defect.**
   - **The claim.** `addLoans` counts recoveries in every other approved or paid run, including later months approved first.
   - **Ordinary instalments.** Limiting the count to earlier months and capping at the balance gives the same amount: min(instalment, total less all recoveries elsewhere).
   - **Settlement.** With the limit, settling would ignore a later month's recovery when working out the principal still owed, so it would collect interest the rule waives. Counting every locked recovery is right: the balance is what matters.
   - **The overlapping case it points at.** Two runs computed before either is approved cannot both recover the same balance. The `loans` input fingerprint includes recoveries in other approved or paid runs, and approval refuses a run whose inputs changed (409 `inputs_changed`) under the lifecycle lock.
   - **Change made.** `TestLoans` now asserts that refusal, and the comment on `addLoans` records the reasoning.
2. **"The recovery database guard accepts off-cycle and out-of-schedule recoveries" (medium): fixed.**
   - **The fix.** `app.loan_recovery_check` (00048) now refuses a recovery outside a regular run, before the month of approval, or beyond the balance left after other approved or paid runs and the run's own other rows (23514).
   - **Tests.** `db/tests/73` covers each case, plus the whole balance at once.

## IMP-109: Loans and advances screens and demo loans (spec, 2026-12-15)

Source: `DESIGN_SPEC_LOANS.md` (the extract of `Loans.dc.html`). Every figure on screen comes from the API (IMP-108); the design's numbers are illustrative.

**Routes and menu.** The design keeps both views in one file, chosen by role. Here they are two routes, as tax declarations are:

- `/loans`, "Loans & gratuity", under My records after Payroll (wallet icon), for anyone with an employee record (409 `no_employee_record` shows the kit's state).
- `/payroll/loans`, "Loans & advances", under Payroll, for `payroll.salary.view` or `payroll.salary.manage` (the API's rule). Decisions are for salary managers only, and never on one's own loan (the row shows "Your request" instead of the buttons).

**Employee view (`/loans`).**

- **Header.** "Loans & gratuity", the design's subtitle, and "Request advance or loan" (primary), which opens the form with Salary advance, 3 months. It is disabled when neither product is available.
- **Key figures (three).**
  - "Advance you can take": the limit, or the reason it is not available.
  - "Personal loan limit": eligible, or after the service years.
  - "Outstanding": the sum over active loans, or "No loans being recovered".
  - Not built: the fourth figure, "Gratuity earned", waits for IMP-110.
- **"What you can borrow".**
  - The two product cards. The facts come from the rule: interest-free; "None up to ₹20,000, 6% a year above" (the whole principal, the rule's wording); the tenure range; approval "Payroll".
  - The chip shows "Eligible" (success), or the reason in the kit's warning tone, a project addition:
    - "Needs a paid payslip";
    - "After {n} year of service";
    - "One already open".
- **"Plan a loan".**
  - **Controls.** Type segmented; an amount slider from ₹5,000 in steps of ₹5,000, up to the product's limit rounded down to the step; tenure chips (advance 2/3/4/6 and loan 6/12/18/24, kept within the rule's range).
  - **The quote.** It comes from `GET /me/loans/quote` on each change: monthly deduction, share bar (warning above the rule's guideline), take-home (net pay less the instalment), "Deducted" month range, interest ("None" when zero) and total repaid.
  - **No payslip yet.** The share and take-home are left out.
- **"Loan history".**
  - Columns: Loan (lead tile SA/PL, title, number), Amount, EMI, Recovered (meter: recoveries/months and the month range), Status.
  - Statuses and tones: Pending (warning), Active (info), Closed (neutral), Rejected (error), Cancelled (neutral). The design draws only Closed, so the other tones are project additions.
  - A pending loan has "Cancel request".
  - There is a no-loans empty state, a project addition.
- **"Good to know".** The design's four items, with the text matching the rule:
  - recovery starts with the payroll run of the month of approval;
  - one advance and one loan at a time;
  - payroll can settle the balance in the next run;
  - the perquisite note with the rule's threshold.
- **Request modal (480px).**
  - **Fields.** Type, Amount (₹ suffix), "Recover over" (the type's chips), Purpose.
  - **Validation after a submit attempt.** Required fields; an advance above the limit; tenure out of range. The API's 409 and 422 answers are shown as the form's problem.
  - **The note.** It comes from the quote, not plain division, adding the perquisite note for a loan above the threshold.
  - **Success.** The status message "Request submitted", and the page reloads.
- **Not drawn.** The record sheet (unused in the design) and the gratuity panels (IMP-110).

**Payroll view (`/payroll/loans`).**

- **Key figures.** Active loans, Outstanding, "Recovered · {month}" (the latest locked regular run) and Pending requests.
- **"Requests" table.**
  - Search; columns Employee (name, purpose), Type, Amount, Tenure, EMI.
  - Approve, and Reject with a reason (a dialog; a project addition, since the API requires a reason).
- **"Active loans" table.**
  - Search; columns Employee, Type, Principal, Outstanding, EMI, Ends.
  - Settle early with a reason (a project addition; BR-LOAN-001 default).
  - A loan already marked shows "Settling next run".
- **Not built.** "Export recovery schedule" (KL-105).

**Demo loans.** In `seedDemoPayroll`, through the API, fictional:

- an advance approved before December's run, recovered in December;
- a pending personal-loan request;
- a rejected advance.

They are made so that the December run, computed and waiting, includes the recovery.

**Tests.**

- **RED first:** Vitest for both views (states, eligibility, quote, request, cancel, approve, reject, settle, axe).
- **The menu:** the navigation test.
- **The demo:** the demo seed test.
- **Mock e2e:** the two pages at three sizes in both themes.
- **Real API:** the payroll spec gains the loans page.

### IMP-109 as built

Differences from the spec and the design (IMP-074 conflicts recorded here):

- **Menu.**
  - "Loans & advances" uses the HandCoins icon, because the menu test requires one icon per item. The design uses its wallet for both views, as one menu per role.
  - "Loans & gratuity" keeps Wallet, as `nav-icons.csv` maps it.
- **Wording.**
  - The page's subtitle leaves out the gratuity estimate until IMP-110 builds it.
  - The request form says "Reviewed by payroll": no manager step, per the BR-LOAN-001 default.
- **Tones and statuses.**
  - Active shows the kit's success tone through StatusPill; the spec said info, but StatusPill has no info tone.
  - The not-eligible reasons read "Needs a paid payslip", "Needs 1 year of service" and "One already open", in the warning tone.
- **The request form.**
  - Its tenure options are the calculator's chips for the type (advance 2/3/4/6, loan 6/12/18/24). The design's fixed 2/3/6/12/24 list cannot preset the calculator's 4 and 18 (a design gap).
  - Its note is the API's quote, not plain division, so interest-bearing loans are right.
- **The calculator.** Take-home is net pay less the quoted instalment, in BigInt paise.
- **Messages.** Success and refusals show as the kit's status and alert messages, as on the other payroll screens; there are no toasts and no Undo.
- **"Good to know".** The perquisite item says payroll does not compute it yet (KL-105), instead of the design's statement that it is taxed.

Tests:

- **RED first:** `loans.test.tsx` and `payroll-loans.test.tsx` (modules missing); the navigation test (two items); the demo test (no loans).
- **Corrected before GREEN** (expectations, not checks dropped):
  - the no-record message;
  - the service chip's wording;
  - `aria-checked` read as an attribute, as other tests do;
  - the settle button's name, "Settle early for {name}", after axe found a label-content mismatch in the mock e2e.
- **Updated:** `app-sidebar.test.tsx` counts twelve tab stops, because the menu gained an item.
- **Fixed after the mock e2e:** axe found dark-mode contrast on primary-soft, so `text-ac-primary-soft-fg` replaced `text-ac-primary` there.

### IMP-109 Codex review (2026-12-15)

A read-only `codex exec` review made two findings. Both were assessed.

1. **"Quote failures and refusals are indistinguishable from loading" (medium): fixed.**
   - **The fix.** `useQuote` keeps a refusal and its reason. The planner shows it as an alert with "Try again", which asks again.
   - **Test.** A new test (RED first) refuses the quote, shows the message, then retries.
2. **"Quote tests assert the request but not the displayed result" (low): partly agreed.**
   - **Not a defect.** The claimed mismatch of figures is not one: the test expects ₹3,280 and ₹1,03,280, which match its fake quote. The review appears to have misread the encoding.
   - **Agreed.** The test did not check that the display follows a new tenure. The fake now answers 24 months with ₹4,432, and the test asserts it.

## IMP-110: The employee's gratuity panel and exit-date estimator (spec, 2026-12-15)

This spec was written after the contract and the RED API test. Both followed the handoff's plan for IMP-110 in SESSION_HANDOFF, which served as the spec until this record.

Source: `DESIGN_SPEC_LOANS.md`, sections "Your gratuity" and "Estimate for an exit date", and the fourth key figure. The rule is BR-GRT-001's provisional default in `statutory.Defaults` (open; not a payout statement).

**API.**

- `GET /me/gratuity` (own record only, not audited). It returns:
  - the company's today and the rule;
  - joining date, completed service and the years counted;
  - Code wages from the salary in force, or null without one;
  - accrued and payable, and whether payable;
  - the day it becomes payable (joining plus the minimum years);
  - one year's formula ("+₹x a year") and a projection after one, three and five more counted years on the same wages.
- `GET /me/gratuity/estimate?exitDate&wages&fixedTerm`. It uses the caller's joining date, with wages defaulting to their own. It returns service, the years counted, the years needed (fixed-term 1, otherwise the minimum), eligibility, the formula, the payable amount and whether the ceiling applied.
  - 422 `/exitDate` when the exit date is not after joining.
  - 422 `/wages` when wages are not more than zero.
- **Same engine as the liability report.** Both handlers use the engine of the liability report (IMP-103), so the two agree. The test checks this against the report.

**Conflicts with the design (IMP-074).**

- **Fixed-term service.** It counts whole years with a part above six months, as the engine does for everyone. The design's pro-rata years (y + m/12) are not the engine's rule.
- **Settlement rule.** The recorded "4 years 240 days at settlement" default belongs to final settlement (KL-103), not this estimate.
- **Joining date.** It is the employee's own and is not editable. The design's estimator lets anyone change it.

**Screen (on `/loans`).**

- **Key figure.** The fourth figure is "Gratuity earned": accrued, with the service.
- **Layout.** A right column of 380px holds "Your gratuity" and "Estimate for an exit date". It moves below the loans column at 1180px or less.
- **"Your gratuity".**
  - **Header and chip.** "Earned so far, as of {day}"; the chip is "Eligible" or "From {month}".
  - **Amount and formula.** The accrued amount and its formula.
  - **Timeline.** Joined, eligible and the next counted year.
  - **Projection bars.** Today, then the three projected points, with "+₹x a year".
  - **No salary.** Without a salary it says the figures appear once payroll records one.
- **The estimator.**
  - **Inputs.** Permanent or Fixed-term, last drawn wages (default the employee's own), the joining date (read-only) and the exit date (default today).
  - **The result.** It comes from the API: headline, amount, formula with "(capped)", service, counted years and eligible from. "Check the dates" shows on a 422 for the exit date.
  - **"How gratuity is worked out".** It uses the rule's own words and says it is an estimate.
- **Not built.** The nominee row (Form F needs document uploads and e-sign, which are not built; say so in the record).

## IMP-110 as built (2026-12-15)

- **API.** `apps/api/internal/payroll/gratuity_me.go`. It reads the caller's employee record (`leave.OwnEmployee`) and the salary in force on the company's today through the caller's own rows. The RLS of 00029 and 00030 already lets employees read their salary, so no migration was needed. Wages are Code wages (`statutory.CodeWages`, with `payrun.ExcludedShare`), as in the liability report. Neither read is audited: it is the caller's own figure, as with the payslip list.
- **Contract.** Two operations, giving 219 in all; the schemas are `MyGratuity` and `GratuityEstimate`. A malformed exit date is a 422 field error, which is the API's convention for query values.
- **Web.**
  - **Files.** `features/payroll/gratuity.tsx` holds `GratuityPanel` and `GratuityEstimator`. The shared `Panel`, `Chip`, `Segmented` and `Row` moved from `loans.tsx` to `loan-parts.tsx`, with no change in behaviour.
  - **Separate read.** Gratuity is read apart from the loans, so a failure shows an alert in its panel and leaves the loans on screen.
  - **Milestones.** The labels sit in three even columns, and only the progress bar is proportional. In the first render, positioned labels overlapped at 71% and 86%.
- **Tests.**
  - `TestMyGratuity` checks the figures against the liability report on the same day, and the projection and estimates against the engine. Its cases: fixed-term after one year, the ceiling (capped), and the 422s.
  - `loans.test.tsx` has four gratuity tests: the figures, not yet payable or no salary, the estimator with fixed-term and bad dates, and a failure that keeps the loans.
  - The mock e2e loans test now checks the estimator. The real-API journey checks Kavin's panel and an estimate.

## IMP-110 Codex review (2026-12-15)

Read-only `codex exec` over the uncommitted change. One finding:

1. **Medium: the projection's `payable` carried the accrued amount.** A projected point before the minimum service showed money that is not payable, and the test accepted either value. **Fixed:** the projection uses the engine's payable amount, and the test asserts it exactly, including zero before five years for Asha.

Codex reported no tenant isolation, authorization, wage-basis, service-counting, eligibility, ceiling or time-zone defect.

## IMP-111: Reimbursement claims, API and database (spec, 2026-12-15)

**Scope.**

- **Requirement:** CLM-001.
- **Design:** `DESIGN_SPEC_REIMBURSEMENTS.md`, extracted from `Reimbursements.dc.html`.
- **Business rules:** BR-CLM-001 (claim types, limits, bills, tax) and BR-APR-001 (the approval chain). Both stay open, and the defaults below are provisional, under the owner's decisions of 2026-12-12 and "for decisions go with defaults please".
- **Research:** `STATUTORY_RESEARCH_2026-12-15_REIMBURSEMENTS.md`.
- **Units:**
  - IMP-111: the database and the claims API.
  - IMP-112: payment with salary through regular payroll runs, and the tax.
  - IMP-113: the screens and the demo claims.

**Defaults recorded (BR-CLM-001 and BR-APR-001).**

1. **Claim types belong to each company.**
   - **Who edits them.** Payroll edits them, with `payroll.settings.manage`. A new company has none, as with leave types and salary components.
   - **Suggested set.** "Add suggested types" adds the design's nine types, plus "Other business expense", from the versioned package `claimplan`. Each type keeps its source.
   - **What a type holds:**
     - the code, name and group (tax-free benefit or business expense);
     - the limit and its period (a month, a year, or none);
     - a limit note (for example "₹8 / km for own vehicle"), the proof needed, and whether a bill is required;
     - whether the manager approves first;
     - the tax treatment: exempt, old regime only, or taxable;
     - whether it is active, and its order.
2. **Limits.**
   - **Tax-free benefits.** They are checked against the tax year (April to March) of the expense date. A monthly limit counts as twelve times the month, as the design does. "Used" is every claim in the tax year that is not rejected or withdrawn.
   - **Business limit notes are not checked.** These are the per-km, per-night and per-day notes, the trips for LTA and the 15 March deadline; they appear as notes only (KL-106).
3. **Bills.**
   - **Uploads are not built** (they need document uploads). The employee states that they have kept the bill (`billKept`).
   - **Types that require a bill** refuse a claim without one (422 `/billKept` `bill_required`).
   - **"Bill missing"** shows for business claims without one. The payroll verifier decides.
4. **Approval chain.**
   - **Manager first, where the type says so.** For those types the claim files an approval request (`reimbursement.claim`) in the shared approvals inbox, for the approver leave uses (`app.leave_approver`, the reporting manager with its fallback). The decision settles the claim. Without an approver it goes straight to payroll.
   - **The suggested set.** Business types go to the manager and then payroll. Tax-free types go to payroll alone, as the policy table and the candidate's `approvals.md` say. The design's form contradicts this, and the conflict is recorded under IMP-074.
   - **Certification fees.** The policy table's "L&D, then payroll" becomes manager then payroll, because no L&D step exists.
5. **Payroll verifies or rejects.**
   - **Who.** All-branch `payroll.salary.manage`, never on one's own claim (403).
   - **Rejection needs a reason** of 3 to 300 characters. The manager's rejection also needs one, a correction to the design, which asks for none (`approvals.md` requires one).
   - **Verified claims are paid** with the next regular payroll run computed after verification (IMP-112).
6. **Statuses.**
   - **Stored:** `submitted`, `approved` (manager done, waiting for payroll), `verified`, `rejected`, `withdrawn`.
   - **Derived:** "Paid" is derived when the claim's run is disbursed (IMP-112). Payroll's paid state is never typed in.
   - **Withdraw.** The owner withdraws a submitted claim. Its approval request is cancelled, and the claim is kept for the audit trail; the design deletes it instead.
7. **The claim itself.**
   - **Fields:** a type (active), an expense date (not in the future, and not before the start of the previous tax year), an amount from ₹1 to ₹10,00,000, what it was for (3 to 300 characters), an optional client project, and whether the bill is kept.
   - **Project.** The project must be one the employee is a member of.
   - **Number.** RC-{year}-{nnn}, per company and year, as loans are numbered.

**API.**

- **Employee:**
  - `GET /me/reimbursements`: types with the caller's used and left for the tax year, claims and key figures.
  - `POST /me/reimbursements`: idempotent, returns 201.
  - `POST /me/reimbursements/{claimId}/withdraw`.
- **Manager:** the approvals inbox shows each claim. `GET /team/reimbursements` lists the claims whose approval step the caller holds, with the step ID; the decision goes through `POST /approvals/requests/{id}/steps/{stepId}/decision`.
- **Payroll:**
  - `GET /payroll/reimbursements` (audited): all claims with key figures and filters.
  - `POST /payroll/reimbursements/{claimId}/verify`.
  - `POST /payroll/reimbursements/{claimId}/reject`.
  - `GET` and `POST /payroll/claim-types`, `PUT /payroll/claim-types/{id}` (optimistic, with an ETag), and `POST /payroll/claim-types/suggested`.
- **Contract checker.** "reimbursements" leaves the checker's reserved path segments, as loans did; the reserved-modules entry keeps what is still blocked.
- **Conflicts.** 409 `not_pending` for a decision on a claim that is no longer waiting.

**Database (migration 00049).**

- **Tables:**
  - `claim_types`;
  - `reimbursement_claims`, with the tenant on every key and the employee, type and project as composite foreign keys;
  - `reimbursement_claim_events`, append-only: who did what, when, and the reason.
- **Access.**
  - RLS: the employee reads their own claims; the approver reads the claims they decide; salary readers read all.
  - Writes go through definer checks for status transitions (SQLSTATE 55000 for a wrong state).
- **Tests.** Database tests, catalogue entries and the data dictionary.

**Tests first.**

- `TestReimbursements`:
  - submit, with the limit, bill and date checks;
  - the manager step through the approvals inbox, and a type with no manager step going straight to payroll;
  - withdraw; verify and reject; never one's own;
  - tenant isolation;
  - type management, the suggested set and its ETag.
- `claimplan` unit tests.
- Database tests for the RLS and the transition guards.

## IMP-111 as built (2026-12-15)

- **Database.**
  - **Migration 00049.** It adds `claim_types` and `reimbursement_claims`. Decisions are columns on the claim, stamped by the definer trigger: who and when for the manager, payroll and a rejection, the reason, and the withdrawal. There is no separate events table. The audit trail records each action, and the claim keeps who decided what.
  - **The approver.** The trigger takes `approver_user_id` from the first step of the claim's approval request. It checks that the request is the caller's own pending `reimbursement.claim` for this claim, so payroll can show who approves without reading the approval rows. A claim cannot borrow someone else's request (db/tests/74).
- **API.**
  - **Package.** `apps/api/internal/reimbursements` holds the handlers. `Lock` and `Settle` are called by the approvals inbox for `reimbursement.claim`.
  - **Claim types.** Reading them needs `payroll.settings.manage` or a salary code. Employees get the active types inside `GET /me/reimbursements`.
  - **Approver.** An employee who is their own approver (for example the HR fallback) goes straight to payroll.
  - **Audit.** Audit rows that name no single record (the list, the suggested set) carry no entity ID.
- **Contract.**
  - **Operations.** Eleven operations on nine paths, giving 230 in all.
  - **`value`, not `amount`.** A claim's figure is `value`, because the checker keeps `amount` for billing.
  - **Reserved segments.** "reimbursements" leaves them. The reserved-modules entry now names bills, checked business limits, LTA trips and the March payout.
  - **Example IDs** are registered in `docs/api/EXAMPLES.md`.
- **Tests.**
  - `claimplan` unit tests: the suggested set, year limits, the tax year, the checks, and taxation by regime.
  - `db/tests/74`: types, claims, readers, each transition, never one's own, and never deleted. Catalogue tests 10 (fingerprint 294) and 16 (audit actions) are updated, and the data dictionary has a "Reimbursements" group.
  - `TestReimbursements`: the full flow through the approvals inbox, with isolation and audit.

## IMP-111 Codex review (2026-12-15)

This was an independent read-only `codex exec`, with five findings. Each was assessed:

1. **High: the database let a claim skip the manager step.** Fixed. When the type has a manager step, the definer guard refuses a claim without an approval request (23514). Without that request, the claim is accepted only if the claimant has no approver, or is their own approver. The guard also refuses a type out of use. db/tests/74 covers both.
2. **Medium: concurrent submissions.** Limits are per employee. A per-employee advisory lock already makes one person's submissions serial, so the check holds.
   - A payroll edit to the type can still land between the check and the insert. The claim is then judged under the terms in force when it was checked. That is accepted and recorded, not changed.
   - `FOR SHARE` from the app was ruled out: row locks need the UPDATE policy, which employees do not pass. The guard holds the type row `FOR SHARE` for the insert.
3. **Medium: claims did not keep the terms they were filed under.** Fixed. The claim keeps its own `claim_group` and `tax_treatment`, taken from the type at insert and frozen afterwards. Readers show the claim's group. Payment (IMP-112) will tax by the claim's treatment. The type's name and code are still shown as they are now.
4. **Medium: the database ranges were wider than the API's.** These were aligned in part.
   - The amount must now be at least ₹1.
   - The rejection reason stays at 1 to 2000 characters in the database. A manager's rejection comes through the shared approvals inbox under its own rules. Payroll's 3 to 300 characters is the API's rule for its own rejections.
5. **Low: an unknown `status` filter returned an empty list.** Fixed. There is no request validator, so the handler answers 422 `/status`. The integration test covers it.

## IMP-112: Paying verified claims with salary (spec, 2026-12-15)

CLM-001, second part. The rules are provisional defaults under BR-CLM-001; see the "Reimbursements (IMP-111)" row of BUSINESS_RULE_DECISIONS. Nothing here claims tax compliance.

1. **Which claims a run pays.** A regular run pays a person's verified claims with an expense date up to the month's last day, when no other approved or paid run has paid them. Off-cycle runs pay none.
   - A person whose line has no salary (`no_salary`) is not paid, and their claims wait.
   - A held line keeps its claims and pays them on release, with the line.
   - Claims after a leaver's last run wait for final settlement (exits, blocked on HR-011; KL-106).
2. **On the payslip.** Claims are earnings in full, never prorated. There is one item per claim type, "Reimbursement: <type name>" (code `RB_<type code>`, no component). They count in gross and net pay.
   - They are not wages for PF and ESI, and not gross for professional tax or LWF. The engine adds them after those are worked out. The PT half-year income (`YTD.HalfGross`) leaves them out.
   - The line keeps its total in a new `reimbursed` column, within gross less one-time pay and arrears.
3. **Tax.** Taxability follows the treatment kept on the claim (IMP-111):
   - `exempt` is never taxable;
   - `old_regime` is exempt under the old regime and taxable under the new one, the regime being the employee's submitted declaration's, else the company's default;
   - `taxable` is always taxable.

   Taxable claims count in this month's taxable income once, and are not projected into later months. TDS follows from that.
4. **Stored.** `payroll_run_claim_payments` has one row per claim a line pays: the run, the line, the claim, the employee, the amount and whether it was taxed. It is written while computing, under the run's guard, removed only with the line, and never changed.
   - A check trigger allows only:
     - the line's run, the claim being a verified claim of the line's employee;
     - a regular run of a month on or after the expense date;
     - the claim's own amount;
     - no other approved or paid run, and no other row in this run, that pays it.
   - Readers: payroll run readers, and declaration readers. The employee reads their own once the run is paid.
5. **Changed inputs.** `app.payroll_input_marks` gains a `claims` fingerprint: the people's verified claims, plus their payments in other approved or paid runs. A claim verified after computing, or paid by another run approved since, makes the run stale, as loans do (IMP-108).
6. **Paid.** A claim is paid once a disbursed run pays it. `app.reimbursement_paid_period(claim)` gives that month to anyone who reads the claim (the claimant, their approver, payroll). The API adds `paidPeriod` (YYYY-MM or null) to every claim.
7. **Variance.** In the comparison with last month, reimbursements count with one-time pay. The categories still add up to the change in gross.

Tests, written first:
- `payrun` unit tests: exempt, taxable, old-regime-only under each regime, not prorated, not in PF, ESI or PT wages, and none for a line without salary.
- `db/tests/75`: the payment guard, the readers, the line column and the fingerprint.
- An integration test: a verified claim paid in a December run, taxed by treatment, the stale-run refusal, `paidPeriod` once disbursed, and an off-cycle run paying none.

## IMP-112 as built (2026-12-15)

- **Engine.**
  - `payrun.Employee.Claims` (`ClaimDue`) feed `payClaims` after PF, ESI, PT and LWF, and before tax. It adds one "Reimbursement: <type>" item per type (`RB_<code>`), `Line.Reimbursed` and `Line.Claims` (`ClaimPayment`, with whether each was taxed).
  - The regime is chosen in one place (`regime`), which `yearTax` now uses too.
  - Bad input (an amount of zero or less, an unknown treatment, a code that does not fit) is `ErrInput`.
- **Database.** Migration 00050:
  - `payroll_run_lines.reimbursed`, with its check.
  - `payroll_run_claim_payments`. Its check trigger is named `_verify` so that the run's guard fires first: permission before state, as the guard's comment asks.
  - `app.reimbursement_paid_period`, and the `claims` fingerprint.
  - Claim-type codes are narrowed to 17 characters, so `RB_` and the code fit the item code's 20. This is a fix forward of 00049. The API now refuses a malformed code with 422 `/code`; before, it reached the database as a 500.
- **API.**
  - `addClaims` loads the claims for regular runs only, since off-cycle runs compute elsewhere.
  - Payments are stored with the lines. The PT half-year income is gross less `reimbursed`. The variance counts `reimbursed` with one-time pay.
  - Every claim carries `paidPeriod`. The run screen names the new `claims` input in its stale-run warning.
- **Contract.** `Claim.paidPeriod`; `claims` added to `PayrollInputCategory`; the claim-type code pattern narrowed. Still 230 operations; no breaking change reported.
- **Tests.**
  - `payrun` (8 new):
    - exempt, several per type, taxable once, old-regime by declaration and by default;
    - outside ESI wages, not prorated, none without salary, input checked.
  - `db/tests/75`: the guard, the readers, never changed, gone with the line, the line column and the fingerprint.
  - `TestClaimsPaidWithSalary`:
    - stale until recomputed;
    - gross, taxable and statutory amounts;
    - paid only once disbursed;
    - December pays only December's claim;
    - four payment rows.

    In that test, TDS is unchanged because Asha's November projection stays under the new regime's rebate. The engine test shows tax rising above it.

## IMP-112 Codex review (2026-12-15)

This was an independent read-only `codex exec`, with one finding, which was fixed:

- **High: a claim could be recorded as paid without being in the pay.** The payment check tested each row against the claim, but not against the line. A writer with run rights could insert a valid payment row for a line whose gross left the claim out. Once that run was paid, the claim would count as paid.
- **Fix.** `app.payroll_run_claims_agree()`, a BEFORE UPDATE OF status trigger on `payroll_runs` named to fire before the transition, refuses approval (23514) unless every line agrees: its payment rows, its `reimbursed` total and its `RB_` earning items must all sum to the same amount.
- **Coverage.** db/tests/75 asserts the trigger's own message, because the approved-by check raises the same SQLSTATE. The catalogue count rose to 297. The full Go suite passed with every approval going through the trigger.

Codex reported no other findings.

## IMP-113: Reimbursement screens and demo claims (spec, 2026-12-15)

CLM-001, third part. Composition and look come from `Reimbursements.dc.html` (`DESIGN_SPEC_REIMBURSEMENTS.md`). Every figure, type, limit and name comes from the API (IMP-111, IMP-112); nothing illustrative is hard-coded. The rules are provisional (BR-CLM-001, BR-APR-001 open).

1. **Routes.** `/reimbursements` serves anyone with an employee record (My records › Reimbursements). `/payroll/reimbursements` (Payroll › Reimbursements) needs a salary code, as `GET /payroll/reimbursements` does.
   - The design draws one file with views by role. The loans precedent (IMP-109) puts payroll's view under the Payroll menu. Recorded as a conflict (IMP-074).
   - There is one menu item each, with an icon of its own.
2. **Employee view.**
   - Header: title, the design's subtitle, and a "New claim" action.
   - KPIs from `GET /me/reimbursements` totals:
     - "Claimed this year": claimed and claims;
     - "Waiting": waiting and its count;
     - "Verified for payroll": verified, sub "Paid with the next salary";
     - "Tax-free balance left": the sum of `left` over types with a year limit, sub "Tax year {start}–{end}".

     The design's illustrative offsets ("+38,400") and dates ("Next credit: 31 Dec", "15 Mar") are not drawn.
   - "Your tax-free benefits · Tax year {yyyy–yy}" has one card per type with a year limit: name, limit note, a bar (used ÷ limit, warning at 90% or more), "{used} of {limit}" and "{left} left". A card opens the form on that type.
   - The claims table, in the kit's table pattern:
     - search and the status segment "All / In progress / Paid / Rejected", where Paid means `paidPeriod` is set and In progress means submitted, approved, or verified and not yet paid;
     - columns Claim (type · number, purpose below), Date, Amount, Bill ("Yes" or "Missing"), Status, and "Open".
     - A "no claims yet" empty state is a project addition.
   - Statuses and tones: Submitted info; Approved pri; Verified warn; Paid ok (verified with `paidPeriod`); Rejected err; Withdrawn neutral (a project addition: withdrawal keeps the claim).
3. **Claim form**, a right-hand drawer, "New reimbursement claim".
   - The sub-line names who decides: "Goes to {approver}, then payroll" when the type has a manager step and there is an approver, else "Goes to payroll".
   - Fields:
     - Claim type, a segmented control over the active types;
     - Expense date;
     - Amount (₹ suffix);
     - "What was it for?";
     - Client project (if billable): "Not billable" and the user's assigned projects, from the existing projects API if one is readable, else the field is left out (recorded);
     - "I have the bill or receipt" (switch; bills are declared, KL-106).
   - Client checks mirror the API's: required fields; a bill where the type needs one; the year limit "Only {left} of your {type} limit is left this year."
   - The API's 422s map to their fields by pointer. Submitting shows the toast "Claim submitted · {amount}".
   - Footer note: "Verified claims are paid with the next salary run."
4. **Record sheet.**
   - Head: type, status, number, date and amount.
   - Alerts:
     - Rejected, with the reason;
     - "Bill missing" when `billKept` is false. There is no upload (KL-106), so no "Upload bill" button.
   - Key-values: amount, expense date, purpose, client project, approver, and "Paid in {Mon yyyy} payroll" or "—".
   - Timeline: Submitted; Manager approval (approver's name, "Not needed" without a step, or "Rejected"); Payroll verification; Paid with salary.
   - Actions: the owner withdraws while submitted or approved. A manager on the team tab approves or rejects with a reason (3 to 300 characters, a project addition: rejection needs a reason). Payroll verifies, or rejects with a reason, never its own.
5. **Team claims** appear on `/reimbursements` as the tabs "Team claims" and "My claims", shown only when `GET /team/reimbursements` returns any claim.
   - KPI: "Waiting for you" (waiting, waitingTotal).
   - Table with an Employee column. "Approve" and "Reject" go through `POST /approvals/requests/{requestId}/steps/{stepId}/decision`.
   - The design's other manager KPIs ("Approved this month", "Billable to clients", "Avg. approval time") have no API source and are left out (recorded).
6. **Payroll view** has the tabs "To verify", "All claims" and "Policy".
   - KPIs:
     - "Waiting for payroll": toVerify and toVerifyTotal;
     - "Verified for payroll": verifiedTotal, sub "Added to the next payroll run";
     - "Missing bills": missingBills.
   - To verify shows approved claims, with "Verify" and "Reject" (with a reason). All claims lists every claim with "Open".
   - Policy:
     - the design's note;
     - the types grouped "Tax-free benefits" / "Business expenses", with columns Claim type, Limit, Proof needed, Approved by ("Manager, then payroll" or "Payroll") and Tax ("Exempt", "Exempt in the old regime", "Taxable"; a project addition);
     - "Edit" for settings managers, a modal with name, limit, period, limit note, proof, bill required, manager step, tax treatment and active, sent with If-Match;
     - "Add suggested types ({missing})" when any are missing, and an empty state that offers them.
7. **Demo data.** `seedDemoPayroll` adds the suggested types and fictional claims for the demo people in every state: submitted with an approver, approved, verified, paid by the demo November run where one exists, rejected with a reason, and withdrawn. Synthetic data only.
8. **Tests** are written first:
   - vitest for the employee, team and payroll views, the form checks and the sheet's actions;
   - mock e2e on three sizes and both themes, with axe;
   - a real-API journey: Asha submits, the approver approves, payroll verifies.

   States: loading, empty, error, success and disabled for each region.

## IMP-113 as built (2026-12-15)

A subagent built this unit under the spec. I reviewed its work and reran every gate myself.

- **Web.** The routes are `/reimbursements` and `/payroll/reimbursements`, with menu items "Reimbursements" under My records (icon Receipt) and under Payroll (icon ReceiptIndianRupee).
  - The main files are:
    - `features/payroll/reimbursements.tsx`: the employee view, team claims and the claim drawer;
    - `payroll-reimbursements.tsx`: the payroll tabs and the claim-type edit dialog;
    - `reimbursement-parts.tsx`: the pills, tabs, claims table, record sheet, timeline and reject dialog.
  - The client is in `payroll-client.ts`. The project field comes from `/me/assignments` and is left out when there are none, or on a 403.
- **Demo data.** `seedDemoPayroll` adds the suggested types and fictional claims in every state:
  - a paid one (verified before the November run);
  - an approved one;
  - one waiting on Asha as fallback approver;
  - one verified after the approver approved it;
  - one rejected by the manager;
  - one rejected by payroll;
  - one withdrawn.

  `TestSeedDemoPayroll` asserts them. The expense dates are fixed in November 2026, as the demo runs are.
- **The API's empty lists.** The real-API journey found `TeamReimbursements.claims` and `MyReimbursements.types` sent as `null` when empty, against the contract, and the page crashed.
  - Fixed in the API (`empty()` in package reimbursements), RED first in TestReimbursements, which asserts `[]` in the raw JSON.
  - The client also reads a null list as empty.
- **Deviations from the design, recorded under IMP-074:**
  - Payroll's view is a separate route.
  - Every rejection needs a reason, because the API requires one; the design's manager reject asks for none.
  - Tax-free types go "to payroll" in the form sub-line (the policy table and candidate `approvals.md`), against the form's "Goes to Karthik Raman, then payroll" (L2356-2365).
  - The status segment is a radiogroup, not the design's tablist.
  - The manager has one KPI ("Waiting for you") instead of the design's four, because the API has no source for the others. "Export claims" and "Paid this year" are left out for the same reason.
  - Withdrawn is a status, so the claim is kept. There is no "Upload bill" (KL-106).
  - The benefit cards are a named group with a visible "Claim" button, not one large button. axe flagged `label-content-name-mismatch` on the single button.
  - The record sheet's scrolling body is a focusable region (axe `scrollable-region-focusable`).
  - The illustrative KPI offsets and dates are not drawn.
- **Policy tab.** It is hidden from a holder of `payroll.runs.manage` alone, because reading claim types needs the settings or salary codes.
- **Found, not fixed (KL-107).** In dark mode a hovered primary button fails axe colour contrast. The cause is the shared kit token `hover:bg-ac-primary-hover`, which is outside this unit. The mock journey submits the claim form with Enter, and says why in its comment.
- **Codex review (read-only, 2026-12-15).** It reported no actionable findings. It found that the actions offered match the API's guards; the status, payment and form validation logic match the contract; mutations reload the lists they affect; and the demo claims are fictional. It did not run the tests; I ran them, as recorded in the test evidence.

## IMP-114: dark-mode hover contrast of primary buttons (KL-107, 2026-12-15)

- **The problem.** In dark mode, `--ac-primary-hover` (`#4C81C7`) gives white text 3.98:1, below the 4.5:1 that WCAG AA requires. The resting `--ac-primary` (`#3A6EB1`) gives 5.2:1. The 2026-12-12 design uses the same value (for example `Activate.dc.html` L38).
- **The conflict (IMP-074).** `tokens.css` must stay a byte-for-byte copy of the approved candidate tokens, so the token itself is unchanged. On accessibility the candidate's approved decisions win over the design.
- **The fix.** Primary buttons take their hover from one place, `primaryHover` in the kit: the hover token in light mode; in dark mode the resting primary plus a `shadow-md` lift.
  - The kit's `primaryClass`, the sign-in submit, the password-reset link and the security settings button use it.
  - A token test (written RED first) requires that the light-only hover class is used nowhere else.
- **Proof.** The reimbursement journey clicks "Submit claim" again instead of pressing Enter, and passes axe at three sizes in both themes. KL-107 is closed.

## IMP-115 and IMP-116: Announcements (HR-013), spec (2026-12-15)

HR-013: "HR publishes announcements to an audience (branch or department), with pinning, scheduling and read counts." The permission matrix row reads: HR V C E a; every other role V (audience). The design is `Announcements.dc.html` (`DESIGN_SPEC_ANNOUNCEMENTS.md`). It draws only HR's authoring list and leaves gaps. Each gap below is filled with a recommended default, marked as a project addition. No statutory or HR policy rule is involved.

**IMP-115: API and database.**

1. **Permission.** A new code `announcements.manage` (tenant scope, admin-assignable, not sensitive). The hr role uses it and org_admin may assign it.
2. **Table `announcements`.**
   - Columns: tenant, id, title (1–120 characters), body (1–5000, plain text), audience_kind (`all`, `branch` or `department`) with audience_id (the branch or department, same tenant, required unless `all`), pinned, email_requested, status (`draft`, `scheduled`, `published` or `archived`), publish_at, published_at, archived_at, created_by, updated_by, version, and the timestamps.
   - A scheduled post becomes published once `publish_at` has passed. This is computed when the post is read, by `app.announcement_state()`, so no job is needed (the API has no scheduler).
   - The checks:
     - a scheduled post needs `publish_at` in the future when it is set;
     - a published post has `published_at`;
     - only a holder of `announcements.manage` with all scope writes;
     - the guard trigger is named before the checks.
3. **Table `announcement_reads`** (tenant, announcement, user, read_at), unique per user and post.
   - A user records only their own read, and only of a post they can see that is published.
   - The read count is the number of reads; the audience size is the number of active users whose employee is in the audience at read time.
4. **Visibility (RLS).**
   - Managers read every post.
   - Others read published posts whose audience is everyone, their employee's branch or their department.
   - A user with no employee record sees only posts for everyone.
5. **Endpoints.**
   - `GET /announcements` returns the caller's feed: published and visible, pinned first, then newest; each post says whether the caller has read it; plus an unread count.
   - `POST /announcements/{id}/read` is idempotent.
   - `GET /hr/announcements?status=` returns the full list with read and audience counts, and KPIs: published in the last 30 days, scheduled, drafts, and the read rate. The read rate is reads ÷ audience over posts published at least 48 hours ago (the design's "Within 48 hours"); it is null when there are none.
   - `POST /hr/announcements` takes title, body, audience, pinned, email and `when` (`now`, `schedule` with `publishAt`, or `draft`).
   - `PUT /hr/announcements/{id}` takes If-Match and edits a draft or a scheduled post; a published post's title and body are frozen, so this returns 409.
   - `POST .../publish` publishes a draft or scheduled post now.
   - `POST .../pin` and `.../unpin`.
   - `POST .../archive` and `.../restore`; restore covers the design's Undo and returns the post to its earlier state.
   - Every write is audited (`announcement.*`).
6. **Delivery.** In-app notifications and email for announcements wait for the notification and email unit (NOTIF-005 is partly built; the outbox serves only sign-in emails). The email request is stored and shown as "Email requested". Recorded as KL-108.
7. **Validation** happens in the handlers, as for every module (there is no request validator): lengths, audience, a schedule time in the future and at most a year ahead.

**IMP-116: screens.**

8. **`/hr/announcements`** (Organisation › Announcements, `announcements.manage`) follows the design:
   - the header and KPIs (the read rate shows "—" without data);
   - a card per post with Pin/Unpin and Archive (toast "Archived" with Undo, which calls restore);
   - the drawer "New announcement", with title, message, "Who should see it", "When" and the two switches. Project additions:
     - "Who should see it" offers everyone, a branch or a department (HR-013), from the org API;
     - "When" adds "Save as draft", and a date and time field for "Schedule";
     - the submit label follows the choice ("Publish", "Schedule" or "Save draft");
     - drafts and scheduled posts can be edited, and published from the card.
   - A status segment "All / Published / Scheduled / Drafts / Archived" is a project addition: without it an archived post could not be found.
9. **`/announcements`** (My records › Announcements, everyone) is a project addition; the design has no reader.
   - It lists the feed with pinned posts first, marks posts unread, and opening a post records the read.
   - The employee dashboard shows the pinned posts in a card ("Pinned posts stay at the top of everyone's dashboard"), linking to the page.
   - The sidebar item shows the unread count.
10. **Demo data and tests.** Fictional posts in every state: two pinned, published, scheduled, draft, archived, and one for a branch. Vitest RED first, mock e2e with axe, and a real-API journey (HR publishes; an employee reads; the read count rises).

## IMP-117 and IMP-118: Help desk (HELP-001), spec (2026-12-15)

The design is `Tickets.dc.html` (`DESIGN_SPEC_TICKETS.md`). HELP-001 (Could, post-MVP) has no business rule. Under the owner's directive of 2026-12-13 ("go with recommended defaults"), each rule below is a provisional default, recorded as BR-HELP-001 in `BUSINESS_RULE_DECISIONS.md`; the SLA targets are configurable data with their source.

**IMP-117: API and database.**

1. **Queues and permissions.** The categories are IT, HR, Payroll and Facilities. Each has a handling code: `helpdesk.it.handle`, `helpdesk.hr.handle`, `helpdesk.payroll.handle` and `helpdesk.facilities.handle` (tenant scope, admin-assignable; HR and Payroll are sensitive).
   - Defaults: it_admin handles IT and Facilities (as the design draws for admin), hr handles HR and payroll handles Payroll. org_admin may assign them all.
   - Any signed-in user may raise a ticket and sees their own (matrix: employee V C o).
   - A ticket is visible only to its requester and to its queue's handlers, so HR and Payroll tickets stay confidential. A handler never handles their own ticket.
2. **Tables.**
   - `helpdesk_tickets` holds: tenant, id, number (`HD-{yyyy}-{nnnn}`, a per-tenant yearly sequence), category, priority (`low`, `normal`, `high`, `urgent`), subject (3–150 characters), details (1–5000), the requester (user, plus the employee and branch snapshot), assignee, status (`open`, `in_progress`, `waiting`, `resolved` or `closed`), first_response_at, resolved_at, closed_at, reopened_count, version and the timestamps.
   - `helpdesk_messages` holds: ticket, author, kind (`reply`, `question` or `resolution`), body (1–5000) and created_at. The design keeps no messages; the candidate promises a conversation thread, so the thread is a project addition.
   - `helpdesk_settings` holds the targets per priority in hours: urgent 4, high 8, normal 24, low 72, calendar hours, plus a reopen window of 7 days. Payroll-style versioned defaults carry their source "provisional default, owner directive 2026-12-13".
3. **Lifecycle.** The guard trigger, named first, checks every transition and who may make it:
   - **Raised.** A ticket starts open.
   - **Assign to me.** A handler takes an open ticket and it moves to in_progress. Taking over from another handler is allowed and audited.
   - **Ask requester.** A handler moves an open or in_progress ticket to waiting, with a question message.
   - **Reply.** A requester's reply moves a waiting ticket to in_progress; a reply on an open ticket leaves it open. A handler's reply moves an open ticket to in_progress and assigns it to them if nobody had it.
   - **Resolve.** A handler resolves an open, in_progress or waiting ticket, with an optional resolution note.
   - **Close.** The requester closes any ticket that is not closed.
   - **Reopen.** The requester or a handler reopens a resolved ticket within the window, or a closed ticket the requester closed while it was open. It returns to open (requester) or in_progress (handler).
   - **Auto-close.** A resolved ticket past the window reads as closed. This is computed when the ticket is read, because there is no scheduler.
   - first_response_at is the first handler message or question.
4. **SLA.** Time used = (now, or resolved_at) − created_at, divided by the priority's target hours, in percent; "Due soon" at 85% or more (the design's threshold). The API returns `slaPercent` and `dueAt`; once a resolved or closed ticket's resolved_at ≤ dueAt it is "Met", otherwise "Missed" (a project addition: the design shows "Met" for every closed ticket). Waiting time is not paused (recorded).
5. **Endpoints.**
   - Requesters:
     - `GET /me/tickets` returns their tickets with KPIs: open, waiting on them, resolved this year, and their average resolution time.
     - `POST /me/tickets` uses an Idempotency-Key.
     - `GET /tickets/{id}` returns the detail with its messages and activity, for the requester or a handler.
     - `POST /tickets/{id}/messages`.
     - `POST /tickets/{id}/close` and `.../reopen`.
   - Handlers:
     - `GET /helpdesk/queue?status=&category=` covers the caller's queues, with KPIs: open in queue, unassigned, close to SLA, resolved this week, and the average first reply.
     - `POST /tickets/{id}/assign` (to me), `.../ask` {message} and `.../resolve` {note?}.
     - `GET /helpdesk/settings` for any handler, and `PUT /helpdesk/settings` (If-Match) for `organization.settings.manage` holders, with all scope.
   - Every write is audited.
6. **Not built, recorded as KL-109:**
   - attachments (they wait for document uploads);
   - email and in-app notifications (they wait for the notification and email unit, like KL-108);
   - on-call paging for urgent tickets;
   - satisfaction rating;
   - inbound email replies;
   - internal notes.

**IMP-118: screens.**

7. **`/helpdesk`**, a requester view for everyone (Support & growth › Help desk):
   - the KPIs;
   - the topic card with the design's six topics as presets;
   - the "My tickets" table with search, the status segment Open/Resolved/All and the filters;
   - the "Raise a ticket" drawer. The attachment switch is left out until uploads exist. The footer note about paging is dropped (not built). The toast quotes the target time from settings.
8. **Agent view** at `/helpdesk/queue` for handlers, with the queue KPIs and the "Ticket queue" table with the SLA meter.
9. **Record sheet** with Details, Activity and a Conversation thread (a project addition), and actions per role as specified in point 3. "Add a reply" is a modal for both roles. "Ask requester" and "Resolve" open a message modal.
10. **Demo data and tests.**
    - Demo tickets: fictional, in every state and every category.
    - Tests: Vitest RED first, mock e2e with axe, and a real-API journey (an employee raises a ticket, IT asks a question, the employee replies, IT resolves, the employee reopens).

## IMP-119 and IMP-120: File uploads and employee documents, spec (2026-12-15)

The design is in `DESIGN_SPEC_DOCUMENTS.md`: Profile's read-only Documents tab, with "Verified" and "Pending review" rows and a "Download" button. The storage contract (`OBJECT_STORAGE.md`) and the scanner, storage and local adapters already exist; the `files` and `employee_documents` tables exist (00005), and the four file and document operations are in the contract but not implemented. The D8 limits were approved by the owner as A20 on 2026-12-10 ("As proposed in SECURITY_CONTROLS §10"). `SECURITY_CONTROLS.md` §10, `OBJECT_STORAGE.md`, `BUSINESS_RULE_DECISIONS.md` and `files.yaml` still say "pending", so they are reconciled in this unit.

**IMP-119: API and database.**

1. **Policy (A20), in one Go table per purpose.** At most 10 MiB; PDF, PNG and JPEG only. The first bytes must match the declared type, or the file is rejected. Upload URLs last 15 minutes and download URLs 5 minutes. The object waits under the quarantine key until it is scanned and checked, and a rejected object is deleted.
   - Purposes: `employee_document` now; `tax_proof`, `ticket_attachment` and `claim_bill` are added by their own units.
2. **`POST /files/uploads`** (Idempotency-Key) validates the name, type and size against the purpose, takes a SHA-256 checksum (a contract field, added if missing), creates a pending row and returns a pre-signed PUT. Uploading needs the purpose's permission (point 4).
3. **`POST /files/{id}/complete`.** The uploader only.
   - **Checks.** Head the object, which must match the declared size and checksum. Open it and sniff its signature.
   - **Scan.** The scan runs synchronously; there is no worker process. The development and test scanner is `scanfake`, which flags only EICAR. With no production scanner chosen (D8), the production configuration refuses to start without one (recorded, KL).
   - **Verdict.** Clean: the object is copied to its final key and the file is `ready`. Infected or mismatched: `rejected`, and the object is deleted. Scanner unavailable: the file stays `pending` and the call returns 409 `scan_pending`, to be retried.
   - **Audit.** Every outcome is audited.
4. **Employee documents.**
   - **Columns.** `employee_documents` gains `status` (`pending_review`, `verified` or `rejected`), `verified_by`, `verified_at`, `review_note` and `uploaded_by`, with checks that they are consistent.
   - **Permission codes.** `employees.documents.view` and `.manage` are added to the catalogue if they are missing (branch or all scope; sensitive). HR has both and org_admin may assign them. The matrix has no documents row; this is the default, recorded.
   - **The employee's own documents.** An employee reads their own documents, and uploads their own with status `pending_review`. This is a project addition, implied by the design's "Pending review".
   - **HR.** HR uploads documents, which are `verified` at once, or verifies or rejects a pending one with a note. Nobody verifies their own document.
   - **Document types.** `offer_letter`, `appointment_letter`, `pan_card`, `passport`, `degree_certificate`, `experience_letter`, `relieving_letter`, `address_proof`, `bank_proof` and `other`. Aadhaar is NOT accepted while BR-DATA-002 is open. That is the recommended default, the safest of options A to C, recorded.
   - **Endpoints.** `GET /me/documents`, `POST /me/documents`, `GET/POST /employees/{id}/documents`, `POST /employees/{id}/documents/{docId}/verify` and `.../reject` {note}, and `GET /files/{id}/download-link`, audited, for whoever may see the record. Delete and replace are left out: a document is never deleted while BR-DATA-001 retention is open; a newer upload stands beside the old one.
5. **Tests.** RED first:
   - DB tests for the checks and RLS;
   - Go integration tests through the local storage adapter over httptest: an upload, a PDF that is really a PNG, EICAR, a wrong size, an expired URL, another company's file, download audit, self-verify refused;
   - the contract check.

**IMP-120: screens.**

6. **Profile › Documents.**
   - A list with name, type, size, date and status ("Verified", "Pending review", "Rejected" with the note), and "Download".
   - An "Upload document" drawer, with the document type and a file picker using the drop-zone pattern of `Payslips.dc.html`, showing "PDF, PNG or JPG, up to 10 MB", upload progress and the errors verbatim from the API.
   - A shared `FileUpload` component that the later units reuse.
7. **The HR employee record** has the same tab with Upload, Verify and Reject (with a note).
8. **Demo data and tests.** Demo documents in each state; small fictional PDFs are generated, never real IDs. Tests: Vitest RED first, mock e2e with axe, and a real-API journey (the employee uploads, HR verifies, the employee downloads).

## IMP-121 and IMP-122: Onboarding (HR-006), spec (2026-12-15)

The design is `Onboarding.dc.html` (`DESIGN_SPEC_ONBOARDING.md`). HR-006 is proposed and HR-007 is blocked. Gaps are filled with recommended defaults under the owner's directives of 2026-12-13 and 2026-12-15, each recorded as BR-ONB-001 (provisional).

**IMP-121: API and database.**

1. **A joiner is an employee record.**
   - The employee status enum gains `onboarding`, a person before their joining day. The record is created by "Add new joiner" with:
     - full name;
     - personal email;
     - designation (the existing designations; the design's grades and CTC ranges have no source, so the range hint is left out, recorded);
     - joining date;
     - branch;
     - reporting manager (an employee picker; the design's free text is replaced, because a manager must exist);
     - annual CTC offered (stored on the onboarding record and sensitive, readable with the salary codes and by HR; it is not a salary revision, which stays in payroll);
     - an optional buddy.
   - The employee code comes from `app.next_employee_code`.
   - The existing invitation still needs a work email. HR may add one and invite the joiner when ready, and the joiner then sees their own checklist.
2. **Table `onboardings`.** One row per employee, holding:
   - the stage: `offer_accepted`, `documents`, `it_setup`, `joined` or `withdrawn` ("did not join" is a project addition);
   - the buddy;
   - the CTC offered;
   - `blocker_note`;
   - `welcome_requested_at`;
   - the people who created and updated it, and its version.
   - Stages move forward one at a time, by HR. Withdraw is allowed from any stage before joined, with a reason, and sets the employee to `exited`.
   - Moving to `joined` needs the joining date to have come and sets the employee to `probation`, which is the default (BR-ONB-001).
3. **Checklist.**
   - `onboarding_checklist_templates` holds the tenant's items: key, group, title, sub-text, owner (`joiner`, `hr` or `it`), whether HR must verify, and position. The suggested set is the design's 13 items, with their source. Payroll items that are blocked forms (Form 11, nominations, tax regime, previous employer's salary, UAN) stay checklist tasks the joiner ticks; their forms wait for HR-007 (recorded).
   - `onboarding_items` holds a copy of the items for each joiner: state `pending`, `done` or `verified`, done_by and done_at, verified_by and verified_at.
   - Joiner items are ticked by the joiner, or by HR on their behalf; IT items only by IT (it_admin, the matrix's "IT items"); HR verifies the items that need it.
   - Progress is counted as done or verified out of the total, by group.
4. **Permissions.**
   - `onboarding.manage` (hr, branch scope; org_admin may assign).
   - `onboarding.it` (it_admin, branch scope; IT items only).
   - `onboarding.view` (payroll, branch scope; payroll items).
   - The joiner sees their own checklist.
5. **Readiness and attention.** These are computed from data with configurable defaults: "At risk" at 7 days and under 80% done; "Behind" at 14 days and under 50%.
   - The attention list is derived from the data:
     - a joiner starting within 7 days with joiner items pending;
     - an IT item pending within 5 days of joining;
     - a joiner without a buddy;
     - any blocker note.
6. **Endpoints.**
   - `GET /hr/onboarding` returns the KPIs, the calendar (the next 6 weeks), the attention list and the board.
   - `POST /hr/onboarding` (Idempotency-Key).
   - `GET /hr/onboarding/{id}`.
   - `PUT /hr/onboarding/{id}` (If-Match): buddy, blocker and joining date while not joined.
   - `POST .../advance`, `.../withdraw` {reason}, `.../remind` (it records a reminder; delivery waits for the email unit, KL-108) and `.../items/{key}` {done or verify}.
   - `GET /me/onboarding` returns the joiner's checklist, their people (manager, buddy and HR partner, who is the HR user who created the record) and the day-one agenda.
   - `GET/PUT /hr/onboarding/settings` covers the template, the agenda and the thresholds.
   - Every write is audited.
7. **Documents.** Document items link to uploads when IMP-119 lands. Until then they are tick and verify only (recorded).

**IMP-122: screens.**

8. **`/hr/onboarding`** (People › Onboarding) follows the design:
   - the KPIs from data;
   - the joining calendar;
   - "Needs your attention", whose actions really remind, assign a buddy or open the sheet;
   - the four-stage board;
   - the "Add a new joiner" drawer, with a designation picker, a manager picker and the CTC;
   - the record sheet with Checklist (the items, as a project addition, plus the design's stage steps) and Details tabs, "Send reminder", "Move to next stage" and "Withdraw".
   - The "New joiner's view" tab previews the selected joiner.
9. **`/onboarding`** is the joiner's own checklist, as the design's joiner view: the ring, the groups, "Your people" and "Day one". It shows in My records only while the user's employee status is `onboarding`.
10. **Demo data and tests.** Fictional joiners at every stage. Tests: Vitest RED first, mock e2e with axe, and a real-API journey (HR adds a joiner, the joiner ticks an item, HR verifies it and advances them to joined).

## IMP-115 as built (2026-12-15)

A subagent built this unit under the spec. I reviewed it and reran the checks.

- **Database (`00051_announcements.sql`).**
  - Tables `announcements` and `announcement_reads`; the audience is stored as two tenant-safe foreign keys, `branch_id` and `department_id`, and `archived_from` lets a restore return a post to its earlier state.
  - Triggers: `announcements_guard` (the permission, and the actor and time stamps) runs before `announcements_verify` (states and frozen content).
  - `app.announcement_state()` treats a scheduled post as published once its time has passed, and `app.announcement_audience_size()` counts the audience.
  - Reads are append-only, one per user per post, and only of a post the user can see.
  - RLS as specified. The code `announcements.manage` is granted to hr, assignable by org_admin, and backfilled into existing roles.
  - Catalogue fingerprint: `302 1d409a4d63f82d0f0a1271611eecedae`.
- **API.**
  - `apps/api/internal/announcements` serves 9 operations (240 in the contract):
    - the feed, and marking a post read;
    - the HR list with KPIs;
    - create, update (If-Match; a post that is already out returns 409 `not_editable` before the version is compared);
    - publish, pin, unpin, archive and restore.
  - Every write is audited; a read is audited on the first read only.
  - The handlers validate the lengths, the audience (an active branch or department) and the schedule (future, at most a year ahead).
- **Demo data.** Two pinned posts to everyone, one for the Coimbatore branch, one scheduled, an Engineering draft and an archived post, all fictional, with reads.
- **Questions the build raised, decided by default:**
  1. A department audience is that department only, not its sub-departments.
  2. "Everyone" counts every active user, including those without an employee record, because they can see those posts.
  3. Managers' feeds are audience-based like everyone's; the full list is the HR page.
- **Codex review (read-only).**
  1. *P1: the Idempotency-Key is not stored, so a retried create can post twice.* True, and true of every create operation in the API; already recorded as KL-70. A shared idempotency store is queued as its own unit (IMP-123), not patched here.
  2. *P2: publishing through PUT was audited only as `announcement.updated`.* Fixed RED first: the edit now also records `announcement.published`.

  It found no tenant-isolation, audience, read-ownership or trigger-order bypass.

## IMP-124 to IMP-126: Exits and final settlement (HR-010, HR-011, AUTH-013), spec (2026-12-15)

**Sources.**
- The design is `Exits.dc.html` plus Profile › Separation (`DESIGN_SPEC_EXITS.md`).
- The rules are the provisional defaults of BR-EXT-001, from `.project/research/EXIT_SETTLEMENT_RESEARCH_2026-12-15.md` section 8. Each rule is a versioned company setting with its source; no compliance is claimed.
- Gratuity uses the BR-GRT-001 defaults and the existing gratuity engine (IMP-103, IMP-110).

**IMP-124: exit cases, clearance and the end of sign-in (API and database).**

1. **Permissions.**
   - `exits.manage`: hr, branch scope; org_admin may assign it.
   - `exits.clear.it`: it_admin.
   - `exits.clear.finance`: payroll.
   - The employee's manager clears the manager item.
   - The settlement uses the payroll codes: `payroll.runs.manage` computes it and `payroll.runs.approve` approves it.
   - Matrix rows L78 and L83.
2. **`exit_cases`.**
   - Fields:
     - the employee;
     - the separation type: `resignation`, `termination`, `retirement`, `end_of_contract`, `absconding`, `medical` or `death` (Profile lists death, so it is kept);
     - the reason and submitted date;
     - the requested and the policy last working day: the submission date plus the notice for the employee's tier, 30 days on probation and 60 confirmed, from the settings;
     - the final LWD, the shortfall days, the waived days and the waiver reason;
     - the recovery-consent flag;
     - rehire (`yes`, `no` or `review`);
     - the exit interview: date and notes, which are sensitive;
     - the status;
     - who created, accepted and confirmed the case, and when.
   - Statuses: `submitted`, `accepted`, `confirmed`, `clearing`, `settling`, `settled`, `closed` or `withdrawn`.
3. **Lifecycle.**
   - An employee resigns from Profile › Separation. The manager accepts the resignation as a step in the approvals inbox (`exit.resignation`), which the design lacks, or proposes another LWD.
   - HR confirms the type, the final LWD and any waiver. HR starts any employer-initiated type directly, with a reason.
   - The employee may withdraw while the case is `submitted`.
   - Confirming sets the employee to `on_notice`; settling sets them to `exited`.
4. **Clearance.**
   - The four teams of the design: IT (devices returned, from the assets module, and access), Finance (advances, loans and open claims, from the payroll data), Manager (handover) and HR (exit interview and No Dues).
   - The teams work in parallel. The design's fixed order is relaxed, and PRD's "Admin" is folded into IT, both recorded.
   - Each item is `pending`, `cleared` or `flagged` with a note.
   - Clearance never holds the settlement or the letters (statutory deadlines, research 8.1): a flagged item becomes a recovery line or a note.
5. **End of sign-in (AUTH-013).** Sign-in and session refresh are refused after the end of the final LWD, in the company's time zone. This is checked in the sign-in path and in session validation, and audited.
6. **Endpoints.**
   - `GET /me/exit`, `POST /me/exit` (resign) and `.../withdraw`.
   - `GET /hr/exits` returns the KPIs, the list and the board.
   - `POST /hr/exits` starts an employer-initiated exit.
   - `GET /hr/exits/{id}`.
   - `POST .../confirm`, `.../clearance/{team}` and `.../interview`.
   - `GET/PUT /hr/exits/settings`.
   - Every write is audited.

**IMP-125: the full-and-final settlement (payroll).**

7. **A settlement is an off-cycle run of kind `settlement`** for one person, reusing the payrun engine. Lines follow research table 8.5:
   - salary for days worked to the LWD, with loss of pay;
   - arrears owed;
   - notice pay in lieu, when the employer releases early;
   - leave encashment of the whole earned-leave balance at fixed gross ÷ 26. A setting switches to "statutory floor only" (handbook 7.11); this needs an owner decision;
   - gratuity if eligible;
   - verified claims not yet paid;
   - the loan and advance balances, within the 50% cap, with the rest shown as receivable;
   - the notice shortfall recovery: fixed gross ÷ 30 × days, set off only against non-wage lines with consent, otherwise shown as receivable;
   - employee PF, ESI, PT and LWF on the wage lines;
   - TDS by the off-cycle method (IMP-092);
   - the net payable, never below zero, with the receivable shown.

   Not built, recorded as KL-110: retrenchment compensation, Telangana service compensation, statutory bonus at exit, asset-loss recovery (the r.18 show-cause), and the PF exit filing. (Renumbered KL-111 on 2026-12-15, because KL-110 went to the onboarding item-scope defect.)
8. **Due dates.**
   - The settlement is due by LWD + 2 working days, on the company calendar; gratuity by LWD + 30 days. Both are shown as overdue badges.
   - Maker-checker as for payroll runs: compute, then approval by someone else (not the subject), then paid with the next bank file (the existing bank-file flow).
9. **Letters.**
   - The service certificate and relieving or experience letter are PDFs, made with the payslip PDF library and fictional templates, available from the LWD (by LWD + 10 days). The design unlocks them after "Paid"; that conflicts with the statutory duty and is recorded under IMP-074.
   - The settlement statement PDF is available after approval.

**IMP-126: screens.**

10. **`/hr/exits`** follows the design: the KPIs, the list and board, and the record sheet with the clearance, F&F, interview and letters tabs. The actions per role are as above.
11. **Profile › Separation:** the employee resigns, sees their case and withdraws while it is submitted.
12. **Payroll's settlement approval** appears in the payroll runs list as kind "Settlement".
13. **Demo cases and tests.**
    - Demo cases are fictional, at every state.
    - Tests:
      - Vitest RED first;
      - mock e2e with axe;
      - a real-API journey: resign, accept, confirm, clear, settle, approve, letters.

## IMP-116 as built (2026-12-15)

A subagent built this unit under the spec; I reviewed its work and reran the checks.

- **Pages.**
  - `/hr/announcements` (Organisation › Announcements, `announcements.manage`) has:
    - the KPIs, with "—" for the read rate when it is null;
    - cards with the Pinned chip, status, audience, date and read words, and Pin/Unpin and Archive, where Undo calls restore and takes the focus;
    - the drawer with the design's presets and copy;
    - the project additions: audience by branch chips or a department, "Save as draft", a date and time for Schedule in the company time zone, a submit label that follows the choice, Edit with If-Match, "Publish now" for drafts and scheduled posts, the status segment, and "Email requested".
  - `/announcements` (My records › Announcements) shows the feed, pinned first, with Unread chips. Opening a post records the read once and updates the sidebar's unread badge, whose accessible name is "Announcements, n unread". The badge refreshes on events and never polls.
  - The employee dashboard has a "Pinned announcements" card with up to 3 posts.
- **Deviations from the design, recorded under IMP-074:**
  - Every post uses the megaphone icon, because the API stores no icon per post.
  - The KPIs are the kit's divided strip.
  - Card titles are h2, to keep the heading order.
  - Card buttons are named with the post title ("Archive {title}"), and wrap under the text below 640 px.
  - The textarea has `aria-invalid` and `aria-describedby`.
  - Older posts read "Published 1 Dec 2026".
  - Confirmations appear in place, as in the other modules, instead of floating toasts.
  - The reader's menu item uses the Newspaper icon, so each item has its own.
- **Real-API journey** (`e2e/real-api/announcements.spec.ts`): HR publishes a pinned post, the employee opens it from the dashboard card, the read count rises, and HR archives the post and undoes it. The browser-test seed has no announcements manager, so the spec is held back until `SeedBrowser` grants `announcements.manage` to the HR user. That grant waits for the onboarding unit, which has `seed.go` open.
- **Codex review (read-only).**
  1. *A fresh Idempotency-Key on each create retry.* Moved to IMP-123: the server stores no keys yet (KL-70), so the client change and the store go together.
  2. *Radio groups without keyboard behaviour.* The hand-made groups in five modules lacked it, so one shared roving-focus helper was built and applied to all of them.
  3. *A scheduled local time that doesn't exist, or is ambiguous, in a daylight-saving zone was silently moved.* It is now refused.
  4. *Focus did not go to the first invalid field.* It does now.

  Fixes 2 to 4 were made RED first.
- **Token test.** The KL-107 test now also scans untracked files (`git grep --untracked`). It has a 30-second timeout because `git grep` runs in a child process, which can exceed vitest's 5-second default on a loaded machine.
- **Review fixes as built.**
  - `components/app/radio-group.tsx` (`RadioGroup`) gives every hand-made radio group a roving tab stop, arrow keys, Home and End, and skips disabled radios. It is applied in the announcement, loan, reimbursement and declaration screens; no raw `role="radiogroup"` is left.
  - `components/app/first-error-focus.ts` moves the focus to the first invalid field after a refused submit, or a 422 response.
  - A scheduled time that the clocks skip, or repeat, in the company time zone is refused with "That time doesn't exist or happens twice in the company's time zone (the clocks change). Pick another time."

## IMP-127: System pages, 503 and offline, spec (2026-12-15)

**Source.** `SystemPages.dc.html` (2026-12-12 export): the states at L2244-2255 and the groups at L2256; the stage markup at L1317-1330 and its CSS at L980-1010.

**Inventory before this unit.**
- 403 "No access": built (`NoAccess` in `components/app/kit.tsx`), shown by every screen on a 403 answer.
- 404 "Page not found": built (`app/not-found.tsx`, `app/(app)/not-found.tsx`, `NotFoundState`).
- 500 "Something went wrong": built (`app/error.tsx`, `app/global-error.tsx`, `app/(app)/error.tsx`, `ServerErrorState`).
- Content "empty": built as the kit's `EmptyState` in every list.
- 401 "Session expired": not built. A 401 answer sends the browser straight to `/sign-in` (`goToSignIn`).
- 503 "Scheduled maintenance": not built. A 503 answer is a generic error line on the screen; on the server, a 503 from the session lookup shows the 500 page.
- Offline "No connection": not built. A network failure is a generic error line.
- 410, 423, unsupported browser, module not enabled: not built.

**Built in this unit.**
1. **503 (service unavailable).** Trigger: the API's `unavailable` problem (503, docs/api/ERRORS.md: a dependency is down or the server is shutting down).
   - `call()` maps 503 to a new outcome, `unavailable`, with its own sentence, and reports it to a connection store (`lib/connection.ts`).
   - In the shell, the store shows the 503 stage in place of the page. The page stays mounted but hidden, so nothing typed is lost. Focus moves to the stage heading.
   - "Try again" asks the API (GET /auth/session; any answer other than 503 means it is back). The shell also checks every 15 seconds. When the API is back, the page returns, focus moves to the page, the change is announced, and every screen whose load failed while ACUBE was down loads again (`useLoad`). A load that failed on a working connection (a 500) is left alone, so two failing loads cannot keep rerunning each other.
   - Server side: when the session lookup answers 503, or the API cannot be reached, the signed-in layout redirects to `/unavailable`, the same stage with "Try again" linking to `/`.
2. **Offline.** Trigger: the browser's `offline` event (or `navigator.onLine` false), or an API call failing with a network error.
   - A banner at the top of the content panel, inside a polite live region: "No connection", "You're offline", the words below and "Try again". The page stays usable and everything typed stays in place.
   - It clears by itself on the `online` event (after a check), on any API answer, or when "Try again" or the 15-second check reaches the API. Failed loads then load again, and "You're back online" is announced.
3. **401 (session expired).** Trigger: a 401 answer to a signed-in screen (`goToSignIn`). The shell shows the 401 stage, "You've been signed out", with "Sign in again" (to `/sign-in`), instead of an unexplained jump to sign-in. Without the shell, the old redirect still happens.

**Design deviations (recorded for IMP-074).**
- 503 (L2251): the kicker and title claim a scheduled upgrade ("Scheduled maintenance", "We're upgrading ACUBE"), with an ETA, steps, "View status page" and a foot about notices. The API's 503 never says why (ERRORS.md), and there is no maintenance schedule or status page. So the stage reads "Service unavailable" / "ACUBE is unavailable right now", has "Try again", and the ETA pill becomes "Checking again automatically". Code 503, gear icon and info tone are kept.
- Offline (L2252): the design shows a full stage that says typed work "is saved on this device and syncs", with "3 changes waiting to sync" and "Last synced". There is no offline store or sync queue, and replaying HR writes later is unsafe. Storing form data on the device would keep personal data in the browser. So it is a banner that keeps the page in place, and the words say what is true: what you typed stays on the page, so you can save it once you're back online. The neutral tone, wifi-off icon, kicker, title and "Try again" are kept.
- 401 (L2246): "sessions end after 12 hours of inactivity" is not a rule in this product (the idle timeout is a company setting), and "you'll come straight back here" contradicts IMP-054 (no return-to after sign-in). The foot about drafts kept on the device is left out (no drafts are kept). The text says sessions end after a period of inactivity or when signed out elsewhere.
- Stage headings are h1, because the stage replaces the page.

**Not built, and why.**
- 423 "Account locked": the API never answers 423. Sign-in limits are 429 and are shown on the sign-in form.
- 410 "Link expired": the API answers unusable invitation and reset links with 404 or 422, and the signed-out screens already say "It may have expired or already been used" in the Login, ResetPassword and Activate frames.
- "Unsupported browser": there is no supported-browser policy to test against, so a detector would invent one.
- "Module not enabled": the API has no per-company module switch.

**Tests.** Vitest RED first: `lib/connection.test.ts`, `lib/api-result.test.ts`, `components/app/use-load.test.tsx`, `features/system/system-pages.test.tsx`, `features/system/connection-gate.test.tsx` and `features/session/read-session.test.ts`. Mock e2e with axe at three sizes and both themes (`e2e/system-pages.spec.ts`), with the mock API answering 503 for the session `e2e-unavailable`.
**Codex review (read-only), 2026-12-15.** (1) Medium: an older, slower check could finish after a newer one and bring the 503 stage back. Fixed RED first: only the latest check counts. (2) Low: the banner also appears after an API network failure while the browser reports itself online, so "Check your internet connection" (L2252) now reads "Check your connection". During the build, a real loop was also found and fixed RED first: a 500 and a network failure could keep rerunning each other's loads, so only loads that failed while ACUBE was down load again.

## IMP-127 as built (2026-12-15)

A subagent built this unit under the spec above; I reviewed it.

**Built now.**

- **503.** An API answer of 503 becomes the `unavailable` result.
  - The shell shows the service-unavailable page over the screen and keeps the screen mounted, so typed text survives. The focus moves to the page's heading.
  - "Try again" and a check every 15 seconds call `GET /auth/session`. Only the loads that failed while the API was down run again, and only the latest check counts.
  - On the server side, `signedInSession()` redirects to `/unavailable`.
- **Offline.** A polite live-region banner shows on the browser's `offline` event, or when an API call fails with a network error, and recovers by itself.
- **401.** "You've been signed out", focused, with "Sign in again".

**Already built:** 403, 404, 500 and the empty states.

**Not built, because the app has no real trigger** (inventing one would mean inventing server behaviour): 423 (the API never answers it), 410 (unusable links answer 404 or 422 and are already handled), an unsupported browser (no browser policy) and a disabled module (no module switch).

**Design deviations, recorded under IMP-074:**

- The 503 page doesn't claim a scheduled upgrade, an ETA or a status page, because the API's 503 never names a cause.
- Offline is a truthful banner, not the design's sync page, because there is no offline store; replaying HR writes from the device would be unsafe.
- The 401 page leaves out "12 hours" (the idle timeout is a company setting), the return-to promise (forbidden by IMP-054) and the drafts.

**Review.** Codex (read-only, run by the subagent) raised two findings, both fixed:

1. A stale check could bring the 503 page back after a newer check succeeded.
2. The offline wording.

**Problem found while building.** A loop between a 500 answer and a network failure kept rerunning each other's loads. The fix was made RED first.

**Tests written after their code:** two, `session.test.ts` and one focus test. Recorded honestly.

## IMP-121 as built (2026-12-15)

A subagent built this unit under the spec; I reviewed it and reran the checks. The catalogue fingerprint is `314 23bdecf9e6be796ecf625fb1c6b1ee0b` before the review fixes.

- **Joiners.**
  - A joiner is an employee with status `onboarding`, created by `app.app_create_joiner` with `next_employee_code` and a first position from the joining date. A department is required because a position needs one, and names are taken as first and last.
  - The CTC offer is kept in the append-only `onboarding_offers` table. It is readable by onboarding managers and salary readers, and each read is audited as `onboarding.offer_viewed`.
- **The onboarding record.**
  - `onboardings` holds the stage, which moves forward one step at a time; withdrawing needs a reason.
  - Joined needs the joining date to have come, and sets the company's joining status (probation by default). Withdrawn sets the employee to exited.
  - The stage and details are frozen once the joiner has joined or withdrawn, and the record is versioned.
  - **Checklist items stay editable after joining:** documents and verification often complete after day one. This is a decision; Codex's finding 4 is recorded here.
- **Checklist.** Templates are copied to each joiner. The owners are the joiner, HR or IT. Verification is by a manager who is not the joiner, and an undo action exists. The joiner ticks their own items through `POST /me/onboarding/items/{key}`.
- **Permissions.** `onboarding.manage` (hr; sensitive), `onboarding.it` (it_admin) and `onboarding.view` (payroll), all branch-scoped; org_admin may assign each.
- **Readiness and settings.** Readiness and the attention list come from the configurable thresholds in `/hr/onboarding/settings`; with no settings saved, the defaults apply with their source.
- **Contract.** The welcome email and reminders are only recorded (KL-108). `EmployeeStatus` gains `onboarding`: five breaking-change entries are approved as an owner-level default and listed in `openapi/approved-breaking-changes.txt`.
- **Codex review** (read-only): two Medium; tenant isolation, bill access, the threshold boundary, versioning, the lock and the Down section had no findings.
  - **Medium (fixed):** the manager step could be redirected. The platform's approval steps policy lets a requester name any approver but themselves, so a claimant writing as `acube_app` could file a request to a colleague of their choosing and submit a claim on it. The claim guard now requires a claim's approval request to name the claimant's approver (`app.leave_approver`) at its first step, for the company's manager-first rule and a type's manager step alike (the same gap existed for IMP-111's manager-step types). The test in `102_claim_settings.sql` ran red first (the misrouted claim was accepted as submitted), then passed. `74_reimbursements.sql` files its requests by hand to a manager who was not yet Asha's approver; its fixture now makes that manager her approver (the HR fallback) first, and removes the grant for its "no approver" check (fixture data; no assertion weakened).
  - **Medium (not a defect, recorded):** the six suggested types are tax-exempt. That is IMP-111's provisional default for business expenses at actuals (all six IMP-111 business types carry it), editable per type and already recorded for the CA to confirm (KL-106); the owner's "benefit types off until the CA sets them" is about tax-free benefit types, which stay off. The code comment now says so instead of "not taxed".
- **Test-first record:**
  - `102_claim_settings.sql` ran red at migration 78 (relation `claim_settings` does not exist); every other file passed. The Codex fix was test-first, as above.
  - `claimplan/settings_test.go` ran red first (the suggested set had 10 types, not the owner's 6; then a compile failure for `CheckClaim`).
  - `TestClaimSettings` and the adapted `TestReimbursements`, `TestClaimsPaidWithSalary` and `TestSeedDemoPayroll` were first run with the handlers (**not red first**). TestReimbursements and TestClaimsPaidWithSalary test IMP-111/112 rules, so they set the company's claim settings out of the way through `PUT /claim-settings` (threshold out of reach, benefit types on, manager-first off); the settings are covered by TestClaimSettings and `102_claim_settings.sql`.
  - `claim-settings.test.tsx` and the four new `reimbursements.test.tsx` cases were first run with the screens (**not red first**).
- **Payroll rule (BR-ONB-001).** A person is paid only once HR has confirmed their joining. `app.joiner_never_joined()` leaves people in onboarding, and withdrawn joiners, out of:
  - monthly and off-cycle runs, and the input fingerprint (`app.payroll_input_marks`, redefined in 00052);
  - the payroll people list;
  - gratuity liability;
  - tax declarations (list and report);
  - loss of pay;
  - the salary structure report;
  - HR's headcount and movement reports.

  `TestJoinersArePaidOnceJoined` and `TestJoinersOutsidePayrollReports` were written RED first, and each fix was proven by removing it.
- **Demo data.** The onboarding demo is seeded before payroll. The joined December joiner gets a salary, a bank account and a PAN, and is in the December run, so December is not stale. `TestSeedDemoPayroll` counts the added person, with comments explaining why; no assertion was removed. `SeedBrowser` grants `announcements.manage` to the HR user.
- **Codex review (read-only).**
  1. *The Idempotency-Key is not stored.* KL-70, to be fixed by IMP-123.
  2. *The CTC in the create response was not audited.* Fixed RED first: `auditOffer` records `onboarding.offer_viewed` on the detail read, on create and on PUT, which are the only responses that carry the offer.
  3. *A branch-scoped HR user could pick a reporting manager outside their scope.* Not changed. The employees module deliberately allows a reporting manager from any branch of the same company (`checkPosition`, `app_change_employee_position`), because approvals go to managers in other branches. Onboarding mirrors that rule and is stricter: the manager must have joined and not left. A test pins the rule (a manager from another company: 422 `/reportingManagerId`). Limiting managers to the HR user's branch would start in the employees module.
  4. *Items change after joining.* Kept, as decided above.

  It found no cross-tenant CTC read, unsafe definer, trigger-order fault, or missed payroll filter.
- **Left open.**
  - A withdrawn joiner's sign-in is left to AUTH-013 (IMP-124).
  - HR with a branch-limited grant cannot invite or edit a future joiner, because of the existing employee coverage rule. Recorded.
  - There is no automatic "did not join".

## IMP-122 as built (2026-12-15)

A subagent built this unit under the spec; I reviewed it and reran the checks.

- **`/hr/onboarding`** (People › Onboarding) has:
  - the header, the tabs and "Add new joiner";
  - the KPIs and the joining calendar, from the API;
  - "Needs your attention", whose actions are real: Remind records a reminder, Assign opens the buddy picker, and Open opens the sheet;
  - the four-stage board;
  - the add drawer, with first and last name, a department, a designation and a manager picker, branch chips and the CTC;
  - the record sheet:
    - Checklist: the design's stage steps plus the items, with tick, undo and verify;
    - Details: edited with If-Match;
    - actions: Send reminder, Move to next stage and Withdraw (with a reason);
    - Alt+↑/↓ moves between joiners;
  - "New joiner's view", which previews a chosen joiner.
- **`/onboarding`.** The joiner's own page has the ring, the groups, "Your people" and "Day one". My records › Onboarding shows only while `GET /me/onboarding` answers.
- **Employee status.** `onboarding` reads "Joining" in the directory, with its own filter, and on the profile.
- **Deviations from the design, recorded under IMP-074:**
  - The API needs first and last names and a department.
  - Pickers replace free text.
  - There is no grade or CTC-range hint, because no data exists for them.
  - Reminders and the welcome email say "recorded" until delivery exists (KL-108).
  - "Ping IT" becomes Open.
  - The board's third bar is "Day one".
  - The tab switch has no fake loading delay.
  - Calendar rows and board cards are list items with the person's name as the button (axe `label-content-name-mismatch`).
- **Codex review (read-only).**
  1. **High:** IT and payroll readers receive and see every checklist item. The API returns them all and the screen renders them all, although the spec gives IT only IT items and payroll only payroll items. **Open, fixed by IMP-128,** the next backend unit: the API and row-level security will filter items by role, with a fix-forward migration, and the screen will render what it gets.
  2. The real-API journey is blocked by the seed. The users are being added to `SeedBrowser` with the help desk unit, and the journey (`e2e/real-api/onboarding.spec.ts`) is held uncommitted until it passes.
  3. **Low:** focus is lost when an action removes its own button (the final advance, verify). Fixed in IMP-128.

## IMP-129 and IMP-130: Platform administration, spec (2026-12-15)

The design is `SuperAdmin.dc.html` and `Companies.dc.html` (`DESIGN_SPEC_PLATFORM_ADMIN.md`). Where the design conflicts with the approved security decisions, the security decisions win, and each conflict is recorded under IMP-074:

- **X-14:** a platform admin is a separate account, never a tenant user.
- **X-23:** no "View as", support-view banner or company switcher; platform admins never see tenant data.
- **PLAT-004 and PLAT-006:** no personal or identity data on the overview.
- **X-24:** no billing tab.
- **X-25:** no branding tab.
- **BR-PLAT-001:** open, so there are no plan, licence or trial values.

**IMP-129: platform API.**

1. **Serve the 13 contracted `/platform/*` operations** that answer 404 today. They run on the database functions and tables that already exist and are tested: the platform session zone, tenant creation with its first admin, suspension and reactivation with a reason, the requests (first-admin re-issue, second admin, suspension) and the platform audit log.
2. **E10: first platform authenticator enrolment (KL-25).**
   - Build it as specified in r5 Part C:
     - the enrolment code in the request body;
     - wrong codes counted and audited;
     - the lock check at start and at confirm;
     - session binding.
   - The `two-step` rate-limit values (P3) are the ones proposed in `PROMPT06_OWNER_REVIEW_PACKAGE.md`, taken as provisional defaults under the owner's directive of 2026-12-13 ("go with recommended defaults", owner-level decisions included) and recorded as such. `first_admin_reissue_min_seconds` takes the package's proposed value on the same basis.
   - U-10 (committing the non-refusal results) takes the package's recommended option.
3. **Overview aggregates.** The new operation `GET /platform/overview` returns, per company: status, created date, the counts of employees and active users, the last sign-in day of any user (a date, never who), and open platform requests. It also returns the platform totals and the latest platform audit events. No names, emails or identity data are returned (PLAT-004 and PLAT-006).
4. **Tests.**
   - RED first: Go integration tests over the platform session, covering every operation, isolation from tenant sessions both ways, the E10 code checks, the counting and the lock.
   - DB tests wherever SQL changes.

**IMP-130: the platform web zone.**

5. **Routes.** `/platform/sign-in` (with two-step and the first enrolment), `/platform` (overview), `/platform/companies` and `/platform/audit`. The zone has its own shell and session cookie, and the platform navigation has exactly three items: Overview, Companies and Audit log.
6. **Screens, following the design where the decisions allow:**
   - The overview: KPIs, the companies' health table without "View as", platform security posture and the needs-attention list.
   - The companies table, with the status filter Active or Suspended (the design's "Trial" waits for BR-PLAT-001) and the card view.
   - The add-company drawer: name, legal name, slug (generated from the name and editable, since the contract needs it), employee-ID prefix, time zone, and the first admin's name and email.
   - The company sheet, with Overview and Settings tabs, and suspend, reactivate and re-issue (each with a reason).
   - The audit log.
7. **Tests.** Fictional demo companies. Vitest RED first, mock e2e with axe, and a real-API journey: sign in as the platform admin, create a company, suspend and reactivate it.

## IMP-131 and IMP-132: Project manager dashboard (X-22), spec (2026-12-15)

The design is `PMDashboard.dc.html` (`DESIGN_SPEC_PM_DASHBOARD.md`). Defaults below follow the owner's directive of 2026-12-13.

**IMP-131: API.**

1. **Who sees what.** A project manager reads aggregates only for the people assigned to projects they manage, using the existing project scope (`app.bound_user_covers_project`, matrix "Timesheets V p"). The aggregates come from a definer function scoped to those projects. No timesheet entries or leave reasons are exposed: only hours, statuses and dates.
2. **`GET /pm/dashboard?week=YYYY-Www`** returns:
   - **KPIs.** Team size, team utilisation this week, hours logged against available, timesheets waiting for the caller's approval, and projects at or above their warn level.
   - **Weekly utilisation per person.** Logged hours, available hours and timesheet status. Available hours are the company's weekly working hours (40 by default, from settings) less approved leave hours (a leave day counts as 8 hours by default).
   - **"Needs your attention" flags,** derived from the data: a timesheet missing after the week ended, utilisation under 60% or over 110% (configurable), a project at or above its warn level, and an approval waiting more than 2 days.
   - **A 6-week approval trend:** submitted, approved and pending per week.
   - **Hours against budget per project:** approved hours, the estimate and a monthly split. Billable hours count only billable assignments; the design's total also includes internal hours, which is corrected.
   - **The approval queue:** the caller's pending timesheet steps from the approvals inbox, with how long each has waited.
3. **Approvals.** Timesheet approval stays on the reporting line (X-18, unchanged): the queue shows what the approvals inbox gives the caller.
4. **Tests.** RED first: integration tests for project scope (a manager never sees people who are not on their projects, nor another company's), the aggregates and the empty states.

**IMP-132: screens.** `/pm` (Work › Project dashboard, for project managers) follows the design's composition. Its "Review n timesheets" link goes to the approvals inbox. Vitest RED first, mock e2e with axe, and a real-API journey.

## IMP-133 and IMP-134: Client directory and project setup, spec (2026-12-15)

The design is `Clients.dc.html` (`DESIGN_SPEC_CLIENTS.md`). The existing `/projects` page and its clients, projects and assignments API are extended, not replaced.

**IMP-133: API and database.**

1. **Clients gain:** industry, city, contact name, contact role, contact email and phone (personal data of a client contact: classified Personal, validated), and billing address.
2. **Client code.** It is generated from the name when it is left blank, and stays editable (the design's form has no code; the API requires one).
3. **Projects gain:**
   - "Warn at", a percentage of the estimate, 80 by default;
   - an optional external key (for example Jira), unique per company.
4. **Statuses stay the approved `active`, `on_hold` and `closed`.** The design's "Archive" maps to closed. "Planned" is not built, because a planned project is `on_hold` until it starts (recorded under IMP-074).
5. **A per-project timesheet approver is not built:** approval stays on the reporting line (X-18).
6. **`GET /assignments`** lists assignments across all projects, with filters for the project, client, person and status.
7. **Approved hours per project and per client** are added to the project and client responses.
8. **Allocation stays above 0 (database integrity).** The design's 0% rows show as "Not allocated" without an assignment.
9. **The assign form's billable value** comes from the project's billable flag and is editable; the API requires it.
10. **Permissions follow the matrix and the current grants:** project managers edit their own projects. The design's read-only manager view is overruled, because permissions win (IMP-074).

**IMP-134: screens.** The `/projects` page gains:

- an Assignments tab;
- the card view;
- the project sheet: Overview, Hours and Team;
- the 3-step project form;
- the client form with the contact fields;
- the assign form;
- "Request assignment change" for people who may not edit. It opens a help desk ticket in the IT queue, or HR's if the person has no IT queue; the default is HR.

Tests: Vitest RED first, mock e2e with axe, and a real-API journey.

## IMP-117 as built (2026-12-15)

A subagent built this unit under the spec; I reviewed it and reran the checks. The catalogue fingerprint is now `323 715d1cc7278960fe4bf4b6cefbf39f0c`.

- **Queues.** `helpdesk.{it,hr,payroll,facilities}.handle`; the HR and Payroll codes are sensitive. it_admin gets IT and Facilities, hr gets HR, and payroll gets Payroll. org_admin may assign all four, and the existing system roles were backfilled.
- **Visibility.** Row-level security lets only the requester and that queue's handlers see a ticket. A handler never handles their own ticket: a CHECK enforces that the assignee is not the requester, the API refuses with 403, and the ticket is left out of their queue.
- **Data.**
  - `helpdesk_tickets`, `helpdesk_messages` and `helpdesk_settings`.
  - Numbers are `HD-{yyyy}-{nnnn}`, taken from a per-tenant yearly sequence with an atomic upsert in the company's time zone.
  - `helpdesk_ticket_events` is written only by a trigger and feeds the activity.
  - `closed_from` records which closed tickets can be reopened.
- **Lifecycle.** The triggers run guard → number → verify. Auto-closing after the reopen window is computed when a ticket is read (`app.helpdesk_ticket_state`). A handler's first message sets `first_response_at`.
- **SLA.**
  - Returned as `sla {targetHours, dueAt, percent, state}`, with the states on_track, due_soon, breached, met and missed. The percent is rounded.
  - Defaults, held in `app.helpdesk_policy` until settings are saved, with the source "Provisional default (BR-HELP-001)": urgent 4 h, high 8 h, normal 24 h, low 72 h; reopen within 7 days; due soon at 85%.
  - Waiting on the requester does not pause the SLA. A ticket closed without a resolution is measured to its closing.
  - Both of these are open questions for the owner, recorded in BR-HELP-001's open points.
- **Assignment and branches.** A handler's reply, ask, resolve or reopen assigns the ticket to them if nobody has it; a requester's reopen keeps the assignee. A requester with no employee record is seen only by handlers whose grant covers all branches.
- **Errors.** 404 when the ticket isn't visible, 403 for the wrong role, 409 for the wrong state (`not_active`, `not_askable`, `closed`, `not_reopenable`), and 422 with a pointer.
- **Endpoints.** As specified; settings are read by handlers and settings managers and written with If-Match. Nine audit actions.
- **Seeds.**
  - Demo: Suresh Babu (IT and Facilities), Priya Venkatesh (HR) and Lakshmi Sundaram (Payroll), with 10 tickets covering every state and category.
  - Browser:
    - `itdesk@` (Irfan IT) and `tara@` (Tara T, a requester) for the help desk;
    - `onboarding.manage` for Hema HR;
    - `joiner@` (Jaya Joshi, created through the API), for the held onboarding journey.
  - TestSeedDemo now expects the counts these users add, changed to exact new values.
- **Codex review (read-only, run by the subagent).**
  - Medium, "a handler can reopen after the window": a false positive. The state function reads such a ticket as closed, and the DB test refuses a reopen after 8 days.
  - Low, a description: fixed.
- **Not built:** KL-109.

## IMP-125a as built: the settlement calculation (2026-12-15)

A subagent built this unit, test-first; I reviewed it and reran the checks.

`apps/api/internal/settlement` is pure: `Compute(rules, Input, Settings)` returns ordered lines (earning, deduction, recovery, info), the totals, the net (never below zero), the receivable, and the due dates. No database is involved; IMP-125 wires it to exit cases and the off-cycle run.

- **Reused:**
  - `payrun.Compute` for the final month: proration, loss of pay, arrears, PF, ESI, PT and LWF. Its own TDS is discarded, because the caller supplies TDS by the off-cycle method (IMP-092).
  - `statutory.CodeWages`, `CompletedService` and `Rules.Gratuity`.
- **Rules and settings.** Every rule is a setting with a provisional BR-EXT-001 or BR-GRT-001 source:
  - notice of 30 days on probation and 60 confirmed;
  - shortfall at fixed gross ÷ 30 per day;
  - notice pay in lieu at ÷ 30;
  - leave encashment at ÷ 26, of the whole balance or the statutory floor;
  - loans within 50% of the cap base;
  - due dates of LWD + 2 working days (settlement), + 30 days (gratuity) and + 10 days (letters).
- **Defaults chosen for ambiguous points,** each a setting and each an open point for the owner, CA or legal adviser:
  - notice is recovered only on resignation, not on death, employer-initiated exits or absconding (9.16);
  - notice pay in lieu is not PF wages (9.14) but counts as a wage line;
  - the cap base is Code wages (9.9), and statutory deductions sit inside the cap;
  - no set-off against claims;
  - medical separation does not waive gratuity's minimum service;
  - the due-date trigger is the LWD (9.1);
  - loans above the cap are receivable, not set off.
- **BR-GRT-001 Q4, on by default.** A fifth year with 240 days worked (190 on a shorter week) counts as five years. The basis line names the days, the rule and the High Court view. When attendance can't show the days, strict five years applies, with a manual-review info line showing the amount that would be due.
- **Codex review (read-only).**
  1. *High: gratuity could be set off through a setting.* Fixed RED first: the setting was removed, and gratuity is never set off (SS Code s.53(6); research section 4).
  2. *High: the shortfall set-off could pass the 50% cap.* Fixed RED first. A `ShortfallInsideCap` setting, true by default as the safer reading of point 9.9, limits the set-off to the cap left after statutory deductions and loans; the rest is receivable. Loans come first, as research 8.5 orders them. Two earlier expectations were re-worked by hand for the new rule.
  3. *Medium: separation types in the recovery setting were not validated.* Fixed.

## IMP-128 as built: onboarding item scope and sheet focus (2026-12-15)

Subagents built this unit; I reviewed it.

- **KL-110: the counts leaked, not the item rows.**
  - The item rows were already filtered by 00052's row policy. What leaked was `app.onboarding_counts`, the definer function behind progress, readiness, the KPIs and the attention list: it counted every item for every reader, with the joiner's last tick time.
  - Fix-forward migration 00054 applies the row policy's rule to the counts:
    - `onboarding.manage`: every item;
    - `onboarding.it`: items owned by IT;
    - `onboarding.view`: the payroll group;
    - the joiner: their own checklist;
    - several codes give the union, with branch scope per code.
  - This replaces 00052's decision to count every item. An IT or payroll reader's progress, readiness and attention list now cover only their own items, so readiness can differ by role.
- **Screen.**
  - Only managers get the "New joiner's view" tab, a deviation recorded under IMP-074.
  - A reader with none of a joiner's items sees "None of this joiner's checklist items are for your role."
- **Focus (Codex's low finding on IMP-122).** The shared helper `components/app/focus-after.ts` (`focusFirst`, `useFocusAfter`) moves focus after any action that removes its own control:
  - the last stage move: to "Open profile";
  - Mark done: to Undo;
  - Undo: to Mark done;
  - Verify: to the item row;
  - Withdraw: to the pipeline tab.

  The outcome is announced through `FlashMessage` (status) and `Problem` (alert).
- **Seed origin bug from IMP-117, found by the help desk screens agent.** `Env.Do` always sent the default test origin, so the browser-test server (which answers only the browser origin) refused the seed's own sign-in and would not start. Every real-API journey was blocked. Fixed RED first: `TestDoSendsTheEnvOrigin` failed with 403, and `Do` now sends the Env's own origin.
- **Codex review (read-only) of the scope fix:** no finding. The counts rule matches the row policy, the definer is safe, and Down restores 00052.

## IMP-118 as built: help desk screens (2026-12-15)

A subagent built this unit under the spec; I reviewed it and reran the build.

- **Pages.**
  - `/helpdesk`, for requesters: topic tiles, "My tickets", the raise form, and a confirmation with the ticket's own SLA target.
  - `/helpdesk/queue`, for any `helpdesk.*.handle` holder: the KPIs and a ticket queue with an SLA meter.
  - `/helpdesk/settings`: managers edit, handlers read only. This page is a project addition.
- **The ticket sheet** has Details, Conversation and Activity tabs. Its actions come from the API's `actions`: Reply, Ask and Resolve open modals. Alt+↑/↓ moves between tickets.
- **Deviations from the design, recorded under IMP-074:**
  - The queue and settings links sit in Support & growth, because icons must be unique and one person can hold several queues.
  - The topic tiles show no response times, because nothing backs them.
  - Attachments and the paging note are left out (KL-109). Confirmations say notifications are not sent yet (KL-108).
  - The requester's "First reply" KPI is averaged over their own tickets.
  - "Overdue" and "Missed" SLA states are added.
  - The sheet adds the ticket number, a Conversation tab and a History list.
  - The table has no sort, grouping, card view or paging.
  - Topic tiles are buttons labelled only by their name, stretched over the tile, because axe flagged `label-content-name-mismatch`.
- **Codex review (read-only):** no findings.
- **Real-API journey.** `e2e/real-api/helpdesk.spec.ts` (Tara raises, Irfan assigns and asks, Tara replies, Irfan resolves, Tara reopens) is held uncommitted with the announcements and onboarding journeys. The browser-test server would not start until IMP-128 fixed the seed origin, and an unfinished migration (IMP-124) is now in the working tree. All three run once IMP-124 lands.

## IMP-135 and IMP-136: Notifications and email delivery (KL-108), spec (2026-12-15)

**Sources.**
- `DESIGN_SPEC_NOTIFICATIONS.md`: the Notifications page, the bell, the dashboard card, the company switches, and Integrations › Email templates.
- Defaults follow the owner's directive of 2026-12-13.
- Where the design conflicts with the approved security decisions, the decisions win and each conflict is recorded under IMP-074:
  - the notifications table forbids salary, bank and identity data;
  - no tokens or codes are sent;
  - no email body is ever logged;
  - two-step codes are TOTP, never emailed.

**IMP-135: API, database and delivery.**

1. **One `app.notify(...)` path** writes the in-app notification. Each module calls it at the event, in the same transaction.
   - A notification carries a type, category, title and link only:
     - the categories are Approvals, Payroll, System, Announcements and Help desk;
     - titles never contain amounts, bank or identity data, or leave reasons. For example, "Your payslip for November is ready", never the net pay.
   - The 19 events that are recorded only or silent today (inventory in the design spec) are wired, each with a test that the event creates the notification for the right recipients and nobody else. The 4 that deliver today are unchanged.
2. **Email.**
   - A new outbox kind `notification`, built on the existing encrypted outbox, claim-and-lease mailer and provider contract. A notification email body is the title plus a sign-in link, with no data.
   - A mailer loop runs in the API process, so one process is enough for the demo.
   - Delivery goes to the existing console sink in the demo. A real provider (KL-28: SES, Resend or SMTP) is an owner decision with a cost, so it is not built. The adapter interface is ready.
   - `notification_deliveries` records each attempt.
3. **Preferences.**
   - Each person can switch email on or off per category in Profile › Notifications, a project addition because the design links "Preferences" to Profile.
   - In-app notifications are always on.
   - Mandatory emails cannot be switched off: security, password and invitation emails, and an exit-case decision.
   - Precedence: a company switch that is off stops that email for everyone; then the template switch; then the person's choice.
4. **Templates.**
   - The design's 25 templates become editable subjects and intro lines over fixed, safe bodies. Placeholders are limited to an allow-list (first name, company, link), so no data fields can be added.
   - Editors hold `organization.settings.manage`, per the permission matrix, which wins over the design's "super admin".
   - There is no per-company branding (X-25), and the design's five email designs become one.
5. **Endpoints.**
   - `GET /me/notifications?category=&unread=`, paged;
   - `POST /me/notifications/{id}/read` and `/read-all`;
   - `GET /me/notifications/unread-count`, which is cheap and polled by the bell at most every 60 seconds, plus on focus;
   - `GET/PUT /me/notification-preferences`;
   - `GET/PUT /notification-settings`, for the company switches and templates.
6. **Tests.** RED first: tenant isolation, recipients per event, no sensitive data in titles (a scanner test over every title template), the outbox and the claim-and-lease delivery path, and mandatory emails that ignore preferences.

**IMP-136: screens.**

7. **Notifications.**
   - The bell shows the real unread count, as a link (the design has no popover).
   - `/notifications` has the All, Unread, Approvals, Payroll and System tabs (plus Announcements and Help desk if the design's tab bar fits; otherwise filter chips), grouped Today, Yesterday and Earlier, with mark as read and mark all as read.
   - The dashboard card shows "Recent notifications".
8. **Settings.** Profile › Notifications holds the preferences. Settings holds the company switches; "Outgoing email" shows "Console (demo)" instead of "Connected". Integrations › Email templates has a preview and an editor.
9. **Messages.** The roughly 40 toasts that promise an email or a notification are corrected to match what is actually sent.
10. **Tests.** Vitest RED first, mock e2e with axe, and a real-API journey: approve leave, the requester's bell count rises, and the notification opens the leave.

## IMP-137 and IMP-138: Tax proofs, spec (2026-12-15)

**Sources.** `DESIGN_SPEC_TAX_PROOFS.md`: the employee's Proofs tab in `Payslips.dc.html`, payroll's `ProofVerification.dc.html`, and the review drawer in `Declarations.dc.html`. This builds on the declarations, windows and TDS of IMP-105 to IMP-107. It needs the uploads of IMP-119/120 (purpose `tax_proof`), so it comes after them. Defaults follow the owner's directive of 2026-12-13.

**Defaults for the open questions:**
1. **Two review surfaces.** Items are verified one at a time on the dedicated Proof verification page, using its status names. The Declarations drawer stays a whole-declaration view that links to it.
2. **Reasons.** Reject and "Ask for info" need a reason, because the PRD requires one.
3. **The deadline.** At the end of the `proofs_due` window, in the company's time zone, unverified items stop counting for TDS from the next run.
   - Proofs submitted late can still be verified until the year's last run. Verified late amounts count from the following run.
   - Shown to the employee as a dated notice.
4. **No "Push to payroll" button.** Verification changes the run's input fingerprint (`app.payroll_input_marks`), so an affected draft run shows as stale and is recomputed. This is the existing pattern.
5. **Files.** A20 wins over the design: PDF, PNG or JPEG, up to 5 files per item, 10 MB each, scanned and stored as the uploads unit specifies.

**IMP-137: API and database.**
1. `tax_proofs`: one row per declared item, with the claimed amount, the verified amount, the status (`submitted`, `needs_info`, `verified`, `rejected`), the reason, the files (through upload references), and who verified it and when. It is versioned and audited.
2. **Partial acceptance.** "Verified" can take a lower amount. The verified amount is at most the declared amount (`min(proof, declared)`), and HR may lower it further with a reason.
3. **TDS** uses declared amounts before the deadline. After it, only verified amounts count. The input marks include the proof states.
4. **Endpoints.**
   - `GET/POST /me/tax/proofs` (submit, resubmit after needs-info).
   - `GET /payroll/tax/proofs?status=&section=` for the queue with its KPIs.
   - `POST /payroll/tax/proofs/{id}/verify|ask|reject|undo`.
   - Permissions are the payroll declaration codes. Proofs are personal financial data: the employee and payroll only, with row-level security and audited reads of the files.

**IMP-138: screens.**
5. **The employee's Proofs tab:** the progress ring, the item cards with a proof amount and an upload area, "Submit proof", and "Other sections".
6. **Payroll's `/payroll/tax/proofs`:** To review, Done and All; the 480px verification sheet; Verify, Ask for info, Reject and Undo.
7. **Tests:** Vitest RED first; mock e2e with axe; a real-API journey of submit, ask, resubmit and verify, ending with the recomputed run's TDS.

## IMP-124 as built: exit cases, clearance and the end of sign-in (2026-12-15)

A subagent built this unit under the spec; I reviewed it and reran the checks. The catalogue fingerprint is now `334 dbae268a4be7a23efe68211cc81293e4`.

- **Permissions.** `exits.manage` (hr, sensitive, branch scope), `exits.clear.it` (it_admin) and `exits.clear.finance` (payroll). org_admin may assign all three.
- **Settings.** `exit_settings` takes its defaults from the settlement package's `DefaultSettings()`, values and sources both, so the rules are not duplicated.
- **Lifecycle.**
  - Statuses: submitted → accepted → confirmed → clearing → settling → settled → closed, plus `withdrawn` (the employee, while submitted) and `cancelled` (HR, below). An employee has at most one open case.
  - Resigning creates an `exit.resignation` step for `app.leave_approver`, who approves it in the inbox and may propose another last working day. A resignation step cannot be rejected; the employee withdraws instead.
  - HR confirms from submitted only when no manager step is pending, and starts employer-initiated exits directly as confirmed.
  - Confirming sets the final LWD, the shortfall (only for the recovery types) and any waiver. It also puts the employee on `on_notice`, with `exit_date` as the final LWD and the prior status kept. Entering settling sets `exited`.
- **Cancel (added after Codex).**
  - `POST /hr/exits/{id}/cancel {reason}` works from accepted, confirmed or clearing, while the final LWD has not passed.
  - It restores the prior status, clears `exit_date`, freezes the case and allows a later exit. It is audited as `exit.cancelled`.
  - It is refused from settling onwards, because payroll has acted.
- **Clearance.** Four items (IT, finance, manager, HR), each pending, cleared or flagged; a flag needs a note. The items are cleared in parallel and never hold the settlement.
  - IT and finance see what is still open: assets held, loans and claims.
  - A clearer sees a case only once it has been confirmed.
  - A manager or approver sees only the manager item.
- **Private fields (after Codex).**
  - Column privileges withhold the reason, note, consent, buyout, shortfall, waiver and cancel reason from `acube_app`.
  - `app.exit_case_private` returns them only to an exit manager covering the employee, or to the employee.
  - Managers, approvers and clearers get null. IMP-125 may widen this for payroll's settlement.
- **The exit interview,** with "fit to rehire", belongs to exit managers only, never the leaver, and each read is audited.
- **AUTH-013.** Sign-in is refused once the employee is exited, or once the day after the final LWD has begun in the company's time zone (`auth.sign_in_refused_exited`). Binding a session then revokes all of the user's sessions (`auth.session_ended_exited`) and answers 401. `tenant.go` commits when binding finds no row, so the revoke and its audit are kept.
- **Defaults.**
  - A requested last working day may be up to 365 days ahead.
  - An interview may be dated up to 90 days back.
  - The overview shows "exited in the last 12 months" as a count, not an attrition rate, because there is no agreed headcount base.
- **Seeds.**
  - Demo: eight fictional cases covering every state.
  - Browser: Ravi IT and Pooja Payroll as clearers, Devi as manager, and Leela L (`leaver@`) as the leaver.
- **Codex review (read-only).** No AUTH-013 bypass, and the `tenant.go` commit is safe. Its two findings were fixed RED first:
  1. a confirmed exit could not be undone: the cancel action above;
  2. managers read the reason and the consent flags: column privileges.
- **IMP-125 must:**
  - add the settling → settled → closed moves;
  - pay in the settlement only what the monthly run did not (the run may prorate `on_notice` people to `exit_date`);
  - use the stored shortfall, waiver and consent;
  - un-reserve the `settlements` path segment.

## IMP-119 as built: uploads and employee documents API (2026-12-15)

Built by a subagent in a worktree and cherry-picked (`56dee6e`); the Codex High finding was fixed RED first in `7d826d7`. Catalogue fingerprint: `341 c219c102aad6b5f03f39a0c204f653cf`.

- **Migration 00056** adds the document status columns, the consistency checks, `employees.documents.view` and `.manage`, and the RLS that lets an employee read and upload their own documents (`pending_review`) and HR upload (`verified`), verify or reject with a note. Nobody verifies their own document. Aadhaar is not a document type (BR-DATA-002 open).
- **Policy** (`apps/api/internal/files/policy.go`, A20): 10 MiB; PDF, PNG, JPEG; signature sniffed; upload URL 15 minutes, download URL 5 minutes; purpose `employee_document` only, later units add theirs.
- **Scanning** runs synchronously on complete. `scanfake` flags EICAR in development and tests. Production refuses to start without a real scanner or S3 (KL-28, D8 provider choice open).
- **Local storage** is served at `/api/storage/local` for development and the browser tests only.
- **Downloads (Codex High, fixed by 00057).** `app.bound_user_downloads_file` allows a link only for a ready file attached to a record the caller may read. An unattached file answers 404, to its uploader too; the `files_select` policy is unchanged so the uploader can still complete and attach it.
- **Not done:** the Idempotency-Key is not stored (Codex Low, KL-70, IMP-123); no Codex re-review of the 00057 fix was run.
- **Demo data:** `seed_documents.go`, fictional documents in each state; no real IDs.

## IMP-120 as built: document screens and the shared upload (2026-12-15)

- **Shared upload** (`apps/web/features/files/upload.ts`): checks the file against the A20 limits locally (the same words as the API: "PDF, PNG or JPG, up to 10 MB"), takes the SHA-256, starts the upload with an Idempotency-Key, PUTs the bytes to the signed URL without credentials, and completes it. Each refusal is one sentence: wrong type or size, extension mismatch, empty file, the direct upload failing, the scan pending (409 `scan_pending`), and each rejection reason. The signed URL is never logged or shown. Later purposes (tax proofs, ticket attachments, claim bills) reuse it with their own purpose.
- **Proxy fix.** The web proxy forwarded only `/api/v1/`, so the local storage adapter's signed URLs (`/api/storage/local`) were unreachable from a browser. It now forwards exactly that path too, and nothing beside it (tested). Production storage is reached directly, not through the proxy (KL-28).
- **My profile › Documents** (`/me/profile/documents`, a new section tab) and **the HR employee record's Documents tab** (shown with `employees.documents.view` or `.manage`) share `DocumentsPanel`: the design's single-card table (Document with a sub-line, Status, Download) and "Showing n of N" footer (Profile.dc.html L1171-1374, L2640-2643).
- **Additions the design lacks (recorded, IMP-074 rule: the design draws no upload or review):** "Upload document" in a dialog (two fields, so a modal per the L2493 rule) with the `.dropz` drop-zone pattern of Payslips.dc.html L855-856, the selected-file row and an indeterminate stage bar ("Uploading…", "Checking … for malware…"); Verify, and Reject with a required note, for documents managers on someone else's record (never on the caller's own list); the "Rejected" status with its note in the row; "No documents yet" as the empty state.
- **Download** asks for the 5-minute link and opens it; the file is served as an attachment. The design's "Preparing… / ready" toast becomes the button's busy label, because the kit has no toast (recorded).
- **Status pills** use the kit's `StatusPill` (rounded) rather than the design's 4px badge, for consistency with every other module.
- **Mock e2e** (`employees-pages.spec.ts`): HR's tab and the employee's list with worst-case names and notes, and the upload dialog's errors, at six sizes and themes with axe. **Real-API journey** (`e2e/real-api/documents.spec.ts`): Devi uploads, Hema HR verifies, Devi downloads. It needs Hema to hold `employees.records.view` in `SeedBrowser` to open the record; that grant is added with the journey's run, after IMP-125 lands, because both units edit the seed.
- **Codex review (read-only).** Medium: after a pending scan, Upload again started a new upload and left another pending file; now the dialog keeps the pending file for the same chosen file and only completes it again (`resume`). Low: the download link was followed without checking it; now only an http(s) link is opened. Both fixed RED first.

## IMP-126 as built: exit screens and the employee's separation tab (2026-12-15)

- **Exits & settlement** (`/hr/exits`, `apps/web/features/exits/`): the design's header card, with a KPI strip built from the API's KPIs. It has a table and card view (remembered as `acube.view.x`), "Search people", Filter with chips (Type, Status; is or is not), the In progress / Completed / All segment and "Showing n of N". Each exit has a record sheet with previous/next and Alt+↑/↓ (Exits.dc.html L1114-1649). The nav item "Exits & settlement" sits under People after Onboarding, for `exits.manage`, `exits.clear.it` and `exits.clear.finance`. The page also admits `approvals.decide`, so a leaver's manager reaches it through the "Open in Exits & settlement" link on the inbox's Resignations tab. The menu item stays with the exit codes, because otherwise it would show to every manager. `?exit=` opens an exit's sheet.
- **Deviations from the design (IMP-074 rule; recorded):**
  - KPIs: "Leaving this month" and the attrition rate give way to the API's counts. Attrition becomes "Exited (12 months)" ("Last working day in the past 12 months"), because there is no agreed headcount base (IMP-124). "F&F pending approval" becomes "Settling".
  - Table: the API's list has neither fit-to-rehire nor settlement status, so the Rehire and F&F columns and filters give way to a Status column and filter. The rehire choice lives in the sheet's Exit interview tab.
  - Toolbar: no Sort, Group or paging, as in the help desk tables, and the API's `board` is unused.
  - Names are plain text, because clearers and managers may not open employee records.
- **Record sheet:**
  - Tabs: Clearance and Exit interview (the interview only for exit managers; the API returns it to them only), plus a project addition, Details, holding the terms: reason, message, notice owed, asked/proposed/final days, shortfall, waiver, consent, buyout, who accepted and confirmed.
  - Actions follow the API's `canConfirm`/`canCancel`/`canChange` (IMP-124): "Confirm terms" (or "Change terms" once confirmed) with type, final LWD, days waived and the waiver reason (required when days are waived), showing "Notice owed: n days, to … by notice."; "Cancel exit" with a required reason.
  - Clearance: each team clears, flags (a required note) or undoes its own item, in parallel. The design's fixed order and "Mark next team cleared" are relaxed, because the teams work in parallel (IMP-124). The context line reads "Still with them: n devices, n loans or advances, n claims".
  - The interview has a date (from the resignation to today), HR notes and Fit to rehire (Yes / No / Review / Not decided).
  - The design's settlement actions ("Send for approval", "Approve F&F", "Relieving letter") wait for IMP-125's screens (below).
- **HR's start form** ("Initiate separation", the kit's right-hand drawer, "Recorded in the audit log"):
  - It opens from "Record separation" on the page; the design only showed a toast pointing to the profile (L2346).
  - It also opens from the HR employee record's new Separation tab (shown with `exits.manage`), with the person fixed. That tab shows the person's exit in progress (found in `GET /hr/exits`, which has no read by employee), with a link to its sheet.
  - Fields: Employee (active or on probation only), a separation type segment (all seven types, preset Resignation), Last working day (final; −90 to +365 days), a free-text Reason and Notes. There is no buyout or waiver here; the waiver is set through Confirm.
- **My profile › Separation** (`/me/profile/separation`, a new section tab):
  - The status card ("No separation in progress" with the design's words, or the case's state), "How separation works" / "Separation progress" with the design's six step labels, the terms and the clearance.
  - "Submit resignation" is the design's centred dialog: Proposed last working day, the design's reasons (preset Career growth), a message to the manager, and "Request notice period buyout". It adds a "Recover any notice shortfall from my final settlement" consent switch when the settings recover it.
  - "Withdraw resignation" shows only while the case is submitted (IMP-124). After that, HR cancels.
  - Deviations: the terms come from the company's exit settings (BR-EXT-001, provisional, with their source shown) instead of the design's fixed 60 days, buyout and leave rules; the handbook link, "Assets to return" and "Leave during notice" are dropped. No notifications are sent yet (KL-108), so the words say who acts next instead of "have been notified".
- **Approvals inbox:**
  - A Resignations tab (`exit.resignation`): "Resignation · last working day asked …", the notice owed and the reason, from `GET /hr/exits/{id}`.
  - Accept opens "Accept resignation", where the manager may "Propose another last working day (optional)". There is no Reject (a resignation can't be rejected, 422). `decide` takes the optional `lastWorkingDay`.
  - If the exit can't be read, Accept is disabled with a note (Codex Medium).
  - The design has no acceptance step anywhere (recorded).
- **Exit settings** (`/hr/exits/settings`, linked from the page header; no menu item; a project addition, since the design has no settings page): notice days on probation and confirmed (0-365), and the types a shortfall is recovered on. Saved with If-Match. Only exit managers whose grant covers every branch get the form (`lib/grant-scope.ts`; Codex Medium); others see the values read-only.
- **My profile header:** it gained `min-w-0`. With five tabs, its tab row's min-content widened the page's grid track on a phone; now the row scrolls sideways (found by the mobile e2e).
- **Full & final tab: not built.** At the end, `git log --oneline -15` showed only `cb555cb feat(settlement): full-and-final settlement calculation` (IMP-125a, the calculation package). The settlement run's contract (`openapi/src/paths/settlements.yaml`, migration 00058) and the regenerated client were still uncommitted work of IMP-125, so the sheet has no Full & final tab, and payroll's runs list has no "Settlement" kind yet. Both follow IMP-125's commit.
- **Mock e2e** (`e2e/exits-pages.spec.ts`; mock data: every status, each clearance state, the longest name, a row without branch or designation, a manager, an IT clearer and an employee on notice): HR's page, cards, sheet and start form; a linked sheet; the IT clearer's narrower view; the employee's tab and the resignation form's checks; the settings; and no access for an employee. Six sizes and themes, with axe. Axe found the clearance buttons' visible text missing from their names; the team now shows in the visible text ("Mark HR cleared").
- **Real-API journey** (`e2e/real-api/exits.spec.ts`, from `apitest.seedBrowserExits`): Leela L resigns, Devi accepts in the inbox, Hema HR confirms, Ravi IT clears, Pooja Payroll flags then clears, and Leela sees her clearance. Written, not run and not committed yet; it runs with the held real-API journeys.
- **Codex review (read-only):** two Mediums, both fixed RED first:
  - The settings form was offered to branch-scoped exit managers, whose save the API refuses.
  - The inbox offered Accept on a resignation whose details failed to load.
  - No Critical, High or Low findings.

## IMP-125 as built: the settlement run, its API and its database (2026-12-15)

A subagent built this unit, test-first (DB test 82 and the Go settlement tests RED before the code).

- **Migration 00058.** A settlement is a payroll run of kind `settlement` for one exit (`exit_case_id`, one per exit). It is opened by `payroll.runs.manage` (never for oneself) for a confirmed or clearing exit whose LWD has passed, for the LWD's month (a trigger, 23514 or 42501). The exit follows its run through audited moves: opening → settling, approved → settled, disbursed → closed; HR cannot set those statuses. `settlements` and `settlement_lines` hold the statement with each line's basis, read by payroll, by HR covering the employee (exits.manage, never their own) and by the employee once approved. Settlement runs take no variable pay or holds; loans, claims and arrears may be paid in them. `app.exit_case_settlement_terms`, `app.settlement_calendar` and `app.settlement_earned_leave` give payroll what it needs without widening the exit's private fields.
- **The double-payment rule.** The settlement pays the final month unless an approved or paid monthly run of the LWD's month already has the leaver's line. Then it pays only the difference: each item, PF, ESI, PT and LWF netted, never below zero, with a `FINAL_MONTH_PAID` info line and `month_paid_run` stored (a trigger checks it). A monthly run of that month or later that still pays a settled leaver is refused approval: 409 `settled_leaver` in the API, 23514 from `app.payroll_run_leavers_settled`. Computing it again leaves the leaver out.
- **Computation** (`payroll/settlements.go`): the monthly run's loaders (salary, unpaid leave, arrears, claims), the leaver's loans settled in full, the year's approved pay for TDS at the margin (the off-cycle method), the earned-leave balance (or the days payroll enters), the working calendar for the due dates, and the company's exit settings. The run's single line carries the items (salary items keep their components; claims become `RB_` items) so the register, bank advice and statutory reports see it.
- **Approval** by someone other than the maker, refused for the leaver, and refused (409) when the input fingerprints changed. `app.payroll_input_marks` now folds the exit's terms into `people`, the leave and calendar into `leave` and the exit settings into `settings` for settlement runs, so the reported categories stay the same. Also refused for changed arrears, an earlier run unlocked, or a missing bank account.
- **API** (contract `openapi/src/paths/settlements.yaml`): list, create (Idempotency-Key, 201), get, compute, approve, the statement PDF; for HR the exit's settlement, its statement and the two letters. Disbursing uses the generic run endpoint and audits `exit.closed`. The generic run endpoints answer 409 `settlement_run` for a settlement; creating a run of kind settlement is 422; the run list leaves settlements out. No /me endpoints: sign-in ends after the LWD (AUTH-013, KL-111).
- **Letters:** plain fictional templates (service certificate, relieving letter) from the LWD of a confirmed exit; no letterhead yet (KL-111). Recorded as a design addition (IMP-074 rule): the design draws the letters as actions only.
- **Demo:** Swathi's settlement computed, Lalitha's approved, Kavya's paid (run `…f350`, the contract's example); the run moves are recorded with the user bound through the data layer.
- **Codex review (read-only).** One finding. *High: the monthly run that paid the final month could be unlocked and approved again after the settlement was computed, leaving stale netting.* Assessed: already refused, because approval checks for an earlier run unlocked after computing (`earlier_run_unlocked`, and rule 6 of the run trigger). A regression test now covers it (`TestSettlementAfterTheMonthIsUnlocked`); no code change was needed.

## IMP-139 as built: the organisation chart (ORG-007) (2026-12-15)

- **Data.** Built from every page of the directory (`GET /employees`, 100 at a time, to the end; a repeated cursor is an error), so no new API. People are counted once, and joiners before their first day and leavers are left out. Roots are the people whose manager is not in the company's directory; several roots sit side by side, ordered by team size, or one above another below 720px. A reporting loop is broken where it is met. The tree is built breadth first, without recursion.
- **Design** (Organisation.dc.html L1020-1075, CSS L168-176, L290-310, L539-550): the root card, the first level with team chips, the second level with each manager's team behind "Show the team of {name}", the "Reporting structure" title, the hint and the chart controls (move, re-centre, zoom, reset, fit, expand and collapse all). Keyboard: arrows pan, + and - zoom, 0 resets, F fits; Ctrl + scroll and double-click zoom.
- **Additions and deviations (recorded):** a third-level member with their own reports shows the count; zoom goes down to 20% (the design's minimum is not stated) so Fit can show a wide chart whole; the chart opens fitted when wider than the screen, never below 50%; it moves smoothly only after the reader moves it.
- **Who sees it.** The tab needs `employees.directory.view` on top of the page's `organization.structure.view`; names link to profiles only with `employees.records.view`. Codex (Medium) noted that directory access alone does not reach the chart: kept, because the chart belongs to the Organisation page (recorded, not changed).
- **Codex review (read-only).** High: the directory was cut off after 100 pages without saying so; fixed. Medium: a very deep chain could overflow the stack; fixed. Medium: Fit stopped at 50%; fixed. All RED first.
## IMP-126b as built: the Full & final tab and payroll's settlements (2026-12-15)

- **Exit sheet › Full & final** (`apps/web/features/exits/exit-settlement.tsx`; Exits.dc.html L2349-2351, L2367): a tab for exit managers, after Exit interview. It reads `GET /hr/exits/{id}/settlement` only when opened (the read is audited). It shows:
  - the design's "Settlement" key-values with the API's lines and labels, in its order; Indian-grouped ₹; "−₹" (U+2212) for deductions and recoveries; then "Net payable", and "Still owed by {name}" when the receivable is not zero;
  - the info lines under "Notes", each with its basis, not counted;
  - "Due dates": the settlement (LWD + 2 working days), gratuity (LWD + 30, only when gratuity is paid) and the letters, with Overdue badges from the API's flags (none once paid);
  - the design's F&F status chip (FFT: Not started, Calculating, Awaiting approval, "Approved, to be paid", Paid);
  - the gratuity review and the "monthly run already paid the final month" notes;
  - "Statement (PDF)", disabled with its reason until approved;
  - "Letters": the service certificate and relieving letter from the final LWD of a confirmed exit, as the API allows.
  With no settlement (404) the tab says who acts next: the manager, HR, or payroll after the LWD (or now, under Payroll runs › Settlements); withdrawn and cancelled exits have none.
- **Payroll runs › Settlements** (`/payroll/settlements`, `features/payroll/settlements.tsx`): Runs and Settlements tabs on the payroll runs page (`runs-tabs.tsx`; the sidebar item stays "Payroll runs"). The list shows "Ready to settle" (the API's `toSettle`) with "Start settlement" for run managers, and the settlements with status, LWD, net, receivable and settlement due with an Overdue badge ("—" before computing). The start form has the pay date (preset to today; on or after the first of the LWD's month), notice pay in lieu (termination, end of contract and retirement only) and earned leave to encash (optional). It posts `createSettlement` with an Idempotency-Key and opens the settlement.
- **One settlement** (`/payroll/settlements/{runId}`): the header ("Settlement · {name}", the run's status, code, type, LWD and pay date); the statement with each line's basis; "Worked out from" (exit status, fixed gross, leave days and whether payroll entered them, shortfall, notice paid and in lieu, set-off base and limit, the dates). The actions:
  - Compute again (manage; draft or computed), with the last-entered inputs prefilled;
  - Approve (approve; computed), held back with the reason for the maker and while `no_bank`;
  - Statement (PDF) once approved;
  - Bank advice (manage with `employees.bank.view` or `.manage`; Codex Medium);
  - Mark paid (manage; approved), through the runs' own endpoints, which close the exit.
- **Refusals:** every 409 and 403 code of settlements.go and the shared run codes has a sentence (`settlementRefusal`). The monthly run's `runRefusal` gained `settled_leaver` and `settlement_run`. 422 pointers land on their fields, and the focus goes to the first invalid field.
- **Deviations and additions (IMP-074 rule; recorded):**
  - The letters open from the LWD (the API's statutory rule), not after "Paid" as the design has it.
  - The API's lines replace the design's six fixed lines. Paise show when not zero.
  - The design's "Leave encashment not applicable" alert (handbook 7.11) is not drawn, because the provisional rule encashes leave (BR-EXT-001).
  - The design's "Send for approval", "Approve F&F" and "Relieving letter" sheet actions are not drawn: approval belongs to payroll (maker-checker), and the letters are in the tab.
  - Settlements are a tab beside the runs instead of a "Settlement" kind in the runs list, because the API lists them apart (IMP-125).
  - Notes, receivable, due dates, "Worked out from" and the basis per line are additions.
  - File names are the app's own (`Settlement_statement_{code}.pdf`, `Service_certificate_{code}.pdf`, `Relieving_letter_{code}.pdf`, `settlement-bank-advice-{code}.csv`), because the client cannot read Content-Disposition through the shared call.
- **Mock data** (`e2e/mock-api.mjs`): Zoë's settlement computed, with a gratuity review, a recovery and a receivable; Lalitha's approved, with crore amounts and both due dates overdue; Om's paid; two exits ready to settle, one with the longest name. The mock payroll user gained `employees.bank.view`.
- **Real-API journey held** (`e2e/real-api/settlements.spec.ts`, uncommitted): Pooja Payroll starts and computes; Charan Checker approves and downloads the statement; Pooja exports the bank advice and marks it paid; Hema HR reads the Full & final tab and downloads the statement and both letters. `SeedBrowser` lacks a leaver ready to settle. In each browser company it needs "Sana S" (no sign-in) with:
  - saved payroll settings, a structure and a salary in force on her LWD;
  - a primary bank account;
  - an exit confirmed by Hema whose final LWD is the company's today minus 3 days.
  The grants are already there (pay@ manage and bank view, chk@ approve, hr@ exits.manage). It was not run: the other unit's migration 00059 was uncommitted.
- **Codex review (read-only):** three Mediums.
  1. Bank advice was offered without bank-detail access. It is now gated on the bank codes; fixed RED first.
  2. A 403 `bank_scope` got a generic sentence. It now falls back to the run words; fixed RED first.
  3. "Mojibake in ₹ and −". Assessed as a false positive: the bytes are UTF-8 U+20B9 and U+2212 (checked), and the screenshots render them correctly. Codex's console decoded them with another code page.
  No Critical, High or Low findings.

## IMP-137 as built: tax proof submission and verification, API and database (2026-12-15)

A subagent built this unit, test-first: `db/tests/83_tax_proofs.sql` failed at migration 58 (only that test) and passes at 59; `payroll/taxproofs_integration_test.go` was written before the handlers (404 from the unserved operations). TAX-002; rules are provisional (BR-TAX-001, BR-TAX-002 open; see BUSINESS_RULE_DECISIONS, "Tax proofs").

- **Migration `00059_tax_proofs.sql`.** `tax_proofs` (one per employee, tax year and section: c80, hra, home_loan, d80dd, d80ddb, d80e, d80g; claimed, status submitted, needs_info, verified or rejected, verified amount, reason, round, reviewer), `tax_proof_files` (append-only; a file belongs to one proof; the round it came with) and `tax_proof_events` (append-only log written by a definer trigger). Triggers in order: `tax_proofs_guard` (who may do what; the employee's change is always a submission, a new round; payroll never changes the claimed amount; stamps the submitter and reviewer) then `tax_proofs_verify` (the closed year, 55000; a declared amount above nil; never a submission over a verified proof; verified at most the lower of claimed and declared, a lower amount with a reason, files in the current round; the allowed moves). `tax_proof_file_guard`: the caller's own proof, being submitted in this transaction, a ready `tax_proof` file the caller uploaded, at most five a round. `app.tax_proof_declared` (invoker) gives a section's declared amount from the latest submission (rent × 12 for hra; nil under the new regime); `app.tax_year_payroll_closed` (definer, search_path pinned, EXECUTE for acube_app only) says whether the tax year's March regular run is approved or disbursed. RLS: proofs read by the employee and by declaration readers (salary readers and run managers, who need the verified amounts to compute); files and history by the employee and salary readers only (Codex High); inserts by the employee only; decisions need `payroll.salary.manage` across all branches. `bound_user_reads_file` gains the `tax_proof` purpose (the employee and salary readers). `payroll_input_marks.declarations` adds the proofs' status, amount and version once the proofs-due date is before the run month's last day, so each decision then makes a computed run stale. Down: local-test guard; restores 00056's file predicate and 00058's marks.
- **Uploads.** File purpose `tax_proof` (A20 limits, `PerRecord` 5) through the shared flow; only a person with their own employee record may upload one. The contract's FilePurpose enum gains the value (recorded in `openapi/approved-breaking-changes.txt` as an owner-level default).
- **Endpoints** (`internal/payroll/taxproofs.go`, contract `paths/taxproofs.yaml`, tag Payroll, all sensitive): `GET /me/tax-proofs` (`listMyTaxProofs`, own record; the seven sections with declared amounts and proofs, regime, proofs due, deadline passed, year closed); `POST /me/tax-proofs` (`submitMyTaxProof`, Idempotency-Key, 201; 409 `not_declared`, `verified`, `year_closed`, `no_employee_record`; 422 `/claimed`, `/fileIds`); `GET /payroll/tax-proofs` (`listTaxProofs`, `payroll.salary.view` or `.manage`; counts, oldest waiting, filter by status and section; audited `tax_proof.viewed`); `GET /payroll/tax-proofs/{proofId}` (`getTaxProof`; branch, the engine's limit for 80C and home loan, reviewer, history, earlier rounds' files; audited); `POST .../verify` (`verifyTaxProof`, optional `verified` and `reason`), `.../ask` (`askTaxProofInfo`), `.../reject` (`rejectTaxProof`), `.../undo` (`undoTaxProofDecision`), each `payroll.salary.manage`, never one's own proof (403), 409 `state` or `year_closed`, 422 `/verified` or `/reason`. Audit: `tax_proof.submitted`, `.verified`, `.info_requested`, `.rejected`, `.undone`, `.viewed`.
- **TDS** (`declarations_run.go`, `applyProofs`): once proofs are due before the run month's last day, under the old regime, 80C and home-loan interest are the lower of verified and declared (nil without a verified proof), the rent the lower of the verified annual rent and declared rent × 12, over 12. 80DD, 80DDB, 80E and 80G proofs are verified but not deducted (KL-104).
- **Demo** (`apitest/seed_taxproofs.go`, after the documents): Asha's 80C verified by Priya, her house rent sent back for more receipts, Arjun's 80C under review, his house rent rejected by Asha and his 80E verified by Asha at ₹25,000 of ₹30,000 with a reason; generated sample PDFs.
- **Deviations (recorded):** paths `/me/tax-proofs` and `/payroll/tax-proofs` instead of the spec's `/me/tax/proofs` (the contract checker reserves the segment "tax"); 80C is one proof for the total; the design's "Push to payroll" is dropped for the stale-run pattern.
- **Codex review (read-only).** High: run managers could read a proof's files and history; fixed RED first in the API (403 on the queue and detail for `payroll.runs.manage` only) and in the database (files and history for the employee and salary readers; the new DB assertions were added before the policy change but not run in between). Medium: two first submissions of one section at once could end in an unmapped unique violation; fixed by construction (`ON CONFLICT DO NOTHING`, then the existing row is locked and submitted again as a new round); the concurrent test (four sessions) passes but did not reproduce the race before the fix. No Critical or Low findings.

## IMP-138 as built: tax proof screens (2026-12-15)

TAX-002, on IMP-137's API (`25b131b`). A subagent built this unit, test-first (Vitest RED for every component before its code). Design: `DESIGN_SPEC_TAX_PROOFS.md` (Payslips.dc.html tab "proof", ProofVerification.dc.html). Rules are the API's provisional defaults (BR-TAX-001, BR-TAX-002 open); nothing here claims compliance.

- **Shared upload pieces** (`apps/web/features/files/file-parts.tsx`): the drop zone over a hidden file input (`.dropz`, stacked, and `.pf-drop`, in a row), the file chip with the red kind tile (`.pf-file`, `.pf-fi`) and `isWebUrl`. They were extracted from IMP-120's upload dialog, and `documents.tsx` now uses them (DRY). The dialog's chip now shows the file kind ("PDF") instead of a file icon.
- **My payroll › Proofs** (`/me/payroll?tab=proofs`, `features/payroll/my-tax-proofs.tsx`), between Declaration and the unbuilt Tax statement (L2548):
  - The top card has the ring ("{done} of {req} submitted"), the proofs-due date with the days left (or "Proofs were due …", or "Payroll hasn't set a proof deadline yet"), the API's rule ("After {date}, payroll counts only verified amounts for your TDS") and the tips.
  - There is one card per declared section, showing the status pill, Declared and Verified, when it was submitted and its round, and payroll's note (needs info, rejected, or verified at a lower amount). The card lists the files sent, each with Download, and has the proof amount (whole rupees), the upload and "Submit proof".
  - A card under review keeps its form behind "Replace proof". After needs info or a rejection, the form is open and its button reads "Submit again". A verified card has no form ("Ask payroll to undo it…").
  - "Other sections" lists the undeclared sections, with "Go to declaration".
  - Empty states: no submitted declaration ("Submit your declaration first"), the new regime ("No proofs needed on the new regime"), no employee record, and nothing declared. A closed year shows a notice and no forms. A passed deadline still lets the employee submit, as the API allows.
- **Proof verification** (`/payroll/proofs`, `features/payroll/tax-proof-verification.tsx`; menu item "Proof verification" under Payroll after Tax declarations, icon SquareCheck):
  - Read with `payroll.salary.view` or `.manage`. Run managers are left out, matching the API.
  - KPIs: Under review (with the oldest wait), Verified (of all proofs), Needs info / rejected, and Proofs due (with the days left).
  - The table has one row per employee and section, with search, a Section filter, the To review / Done / All segment with counts, and "Showing n of N". The wide table scrolls sideways and can be scrolled from the keyboard.
  - The 480px sheet has previous and next (also Alt+↑/↓) over the list it was opened from. Its Proof tab shows the lower-than-declared or higher-than-declared alert, payroll's reason, the amounts (the eligible limit is marked "provisional; guidance only"), the reviewer and the history. Its Documents tab lists this round's files and earlier rounds' files, each with Download, through the audited short-lived link; only http(s) links are followed.
  - Decisions (`payroll.salary.manage`, never on one's own proof):
    - "Verify ₹{min(proof, declared)}" in one click;
    - "Verify a lower amount" (amount at most the cap, with a 3–500 character reason);
    - "Ask for info" (from under review only), with a reason;
    - "Reject" (from under review or needs info), with a reason;
    - "Undo" (from verified or rejected).
    The sheet closes on a decision, as in Reimbursements. On one's own proof the sheet says "This is your own proof. Another payroll manager decides it."
  - Every 409 and 422 code gets a sentence (`proofRefusal`, `submitRefusal` in `tax-proofs-logic.ts`).
- **Deviations from the design (IMP-074 rule; recorded):**
  - Files: A20 wins over "one PDF per item". The upload takes PDF, PNG or JPG, up to five files of 10 MB each. Each file is uploaded and scanned as soon as it is chosen; a pending scan gets "Try again" (resume), and a sixth file is refused with a sentence. The prototype attaches a fixed file name.
  - The ring counts every declared section, not only 80C and HRA. 80E has a card (the API takes its proof). 80DD, 80DDB, 80E and 80G say "Recorded for payroll; not yet used for TDS" (KL-104).
  - The employee sees "Needs info", "Rejected", payroll's reason and the files sent, which the design does not draw.
  - The fixed date, "44 days left", "5 working days", "January TDS" and "HR" give way to the API's due date and "payroll". The proof-higher message says payroll verifies up to the declared amount, the API's cap; the design says "the eligible limit".
  - The Proofs tab has no count badge: the tabs are drawn on the server without the data.
  - Payroll: there is no "Send reminders" (no API; notifications are KL-108) and no "Push to payroll" (IMP-137: a decision marks a computed run stale). The sheet also has no copy code.
  - The KPI "Awaiting review" is named "Under review" (Codex, below). "Of 214 employees: 38%" becomes "Of n proofs": there is no headcount base. The table has no Branch filter, Sort, Group or card view, as in the help desk and exit tables; the Section filter is a select.
  - The sheet's Document tab is "Documents", with files to download in place of the design's preview placeholder.
  - Ask, Reject and a lower verification ask for a reason, which the design does not (spec default 2; the PRD needs one).
- **Mock data** (`e2e/mock-api.mjs`): the employee's proofs in every state (a long file name, a long note, verified lower, rejected, not submitted, not declared). Payroll's queue has every status, the longest name with a long branch, ₹1,25,00,000, a row without a branch, and the mock payroll user's own proof. Details have the history and earlier files.
- **Real-API journey** (`e2e/real-api/tax-proofs.spec.ts`; not run here, because the seed was being changed by another agent): Tara T declares PPF under the old regime and submits. She uploads and submits an 80C proof. Pooja Payroll asks for more. Tara submits again at ₹48,000 with another file. Pooja downloads it and verifies ₹48,000, and Tara sees it verified. It uses only existing seed users: tara@ (seedBrowserHelpdesk) and pay@ (seedBrowserPayroll, `payroll.salary.manage`, no employee record). It assumes the declaration window is open in the browser companies, as the payroll journey does for Kavin. Not covered: the recomputed run's TDS.
- **Codex review (read-only).** One Medium: the "Awaiting review" KPI counted only the Under review status, while the To review segment also holds Needs info. Assessed: the count follows the design (L2254), and Needs info has its own KPI, so `toReview` would count it twice. Fixed RED first by naming the KPI "Under review" ("Oldest waiting n days"). No Critical, High or Low findings.

## IMP-135 as built: notifications and email delivery, API and database (2026-12-15)

A subagent built this unit, test-first: `db/tests/84_notifications.sql` failed at migration 59 (only that test: `app.notification_types` missing) and passes at 60; each module's integration test gained its recipients assertions before the run that checked them, and `activity/notifications_integration_test.go` was written before the handlers were served. KL-108 is partly resolved; the defaults are in BUSINESS_RULE_DECISIONS ("Notifications and email").

- **Migration `00060_notifications.sql`.** `app.notification_types`, the catalogue (39 types: category, fixed title, link, whether it emails, whether mandatory, the settings page's group, name and trigger, the default subject and intro; CHECKs keep titles free of digits and of any placeholder but `{month}`, `{date}`, `{year}` and `{ticket}`, and templates to `{first_name}`, `{company}` and `{link}`). `notifications.category` (five values, default system). `notification_settings` (the company's email switch per category), `notification_templates` (subject, intro, enabled; a type that sends no email or a mandatory email turned off is refused by a definer trigger) and `notification_preferences` (a person's email choice per category; row security: one's own rows only). Settings and templates: restrictive policies for all-branch `organization.settings.manage`; no deletes.
- **One writer, `app.notify(type, users, employees, params, email)`** (definer, search_path pinned, EXECUTE for acube_app only). Recipients are active users of the bound company only: the listed users and the users of the listed employees, each once. Parameters are checked by pattern (month "November 2026", date "24 Dec 2026", year, ticket "HD-2026-0001") and must appear in the title. For an emailing type it writes a delivery: suppressed with its reason (company_switch, template_switch, preference, not_configured) or an encrypted outbox row of kind `notification` (subject, intro, title, link; a CHECK ties the kind to `source_kind = 'notification'`) and a queued delivery. Mandatory types skip the three switches. `mailer_claim_next` and `mailer_mark_sent` (same signatures and grants) keep the delivery in step: attempts counted, accepted when sent, failed (`gave_up`) after five attempts.
- **Helpers:** `app.notification_audience(kind, id)` (everyone: every active user, as an announcement's feed; employees: users of employees, not joiners not yet joined nor leavers gone; branch or department: those whose position today is there), `app.notification_holders(code, branch)` (active users holding a code for use, all-branch or in the branch), `app.notification_email_configured()`. Go: `module.Notify`, `Holders`, `Audience`, `Without`, `MonthTitle`, `DateTitle` (`internal/module/notify.go`); the notification commits with its event's transaction.
- **Events wired (19):** leave applied and decided; attendance correction asked and decided; timesheet submitted and decided; reimbursement submitted (to the approver, or payroll's all-branch `payroll.salary.manage` holders when there is no manager step), approved by the manager (then payroll), verified or rejected; payroll run paid (payslip ready, lines without a hold), unlock asked (run approvers but the asker) and decided (the asker); loan decided; tax declaration window first set; asset assigned, returned, request moved; resignation submitted (HR of the branch and the approver), decided; exit started and confirmed (mandatory); onboarding welcome and reminder (joiners with a sign-in only); holiday calendar published; announcement published (now, by edit or by publish; email as HR asked); help desk raised, picked up, question, reply (either way), resolved, closed (assignee, else the team), reopened by the requester.
- **Not wired:** scheduled announcements that come out on their own (no write to hang it on), tax proof notices, a released salary hold, a handler reopening a ticket, sign-in emails (unchanged, outside the catalogue).
- **Endpoints:** `GET /me/notifications` gains `category` (422 `/category` when unknown) and each item its `category`; `POST /me/notifications/read-all` (`markAllMyNotificationsRead`, optional category, `{marked}`); `GET/PUT /me/notification-preferences` now also carry `email` (the five categories; in-app entries stay mandatory, channel email on a single type is 422 `/data/{i}/channel`; audited `notification.preferences_updated`); `GET/PUT /notification-settings` (`getNotificationSettings`, `updateNotificationSettings`; all-branch `organization.settings.manage`; categories, templates with defaults and `edited`, the placeholders, `outgoingEmail.delivery` console or none; 422 pointers for placeholders, line breaks, unknown types; 422 `mandatory_notification` for a mandatory email turned off; audited `notification.settings_updated`, no entity id).
- **Delivery:** the demo's `ConsoleSender` prints a notification email as its subject and sign-in link only. The API process (`cmd/api`) still has no mailer loop: no provider exists (KL-28), so this unit adds none (recorded, KL-108).
- **Demo:** the seed's own events now write notifications; every demo employee with a sign-in also gets one fictional notification per category over the last days, the older ones read.
- **Deviations (recorded):** the list filter keeps its name `unreadOnly` (the brief says `unread`); the design's company "In-app notifications" switch is not built (in-app is always on).
- **Codex review (read-only, `codex exec -s read-only`).** No Critical, High or Low. Medium 1: `app.notify` skipped a mandatory email when the caller passed `p_email = false`; fixed RED first (`84_notifications.sql` failed with "got none", then passes): a mandatory type now emails whatever the caller asks. Medium 2: catalogue links "do not exist": not reproduced; they are web routes (every link has a page under `apps/web/app`), not API paths. Medium 3: an unknown category "silently ignored": not reproduced; the contract's request validation answers 422 at `/categories/{i}/category` and `/email/{i}/category` before the handler; the two cases are now asserted in `TestNotificationSettings` (they passed when written).

## IMP-123: Idempotency store, spec (2026-12-15)

**Why.** KL-70: every creating `POST` accepts `Idempotency-Key`, but no key is stored, so a create retried after a lost answer runs twice (a second employee, a second leave request) or answers 409 for the caller's own record. The contract (`components/parameters/IdempotencyKey`, docs/api/README.md) already promises: the same key and body return the original result; the same key with another body is 422 `idempotency_key_reused`. Threat T-A11 names idempotency keys. Defaults follow the owner's directive of 2026-12-13 (recommended defaults, recorded).

**Decisions.**
1. **Table `idempotency_keys`** (migration 00061): company, user, operation (the contract's operation ID), key, request fingerprint, status (`in_progress` or `completed`), the stored answer's status, the sealed answer, `locked_until` (the in-flight lease) and `expires_at`. Primary key (company, user, operation, key). Row-level security: the company policy plus a restrictive own-user policy, so a key is only ever seen by the person who sent it.
2. **Scope.** A key belongs to one person in one company for one operation. Another person's, another company's or another operation's identical key is independent.
3. **Key format.** 1 to 100 visible ASCII characters (0x21 to 0x7E). The contract's `minLength: 8` becomes 1 (a relaxation, not breaking; the owner's suggested "1 to 255" is capped at the contract's existing 100, which every client already meets). Anything else is 422 `validation_failed` with pointer `Idempotency-Key`. The header stays optional.
4. **Fingerprint.** SHA-256 over the method, the path with its query, and the exact body bytes (after the contract's body validation), each length-prefixed. A retry must send the same bytes; the web client does.
5. **Outcomes.** First use reserves the key (`in_progress`) in its own committed transaction, bound to the caller's session, before the handler runs; then the handler runs as before.
   - Same key, same fingerprint, completed: the stored answer (status, `Content-Type`, `Location`, `ETag`, `Cache-Control`, body), with `Idempotency-Replayed: true`. Nothing runs again: no second row, audit event or notification.
   - Same key, another fingerprint: 422 `idempotency_key_reused` (whatever the first request's state).
   - Same key, same fingerprint, still in flight: 409 `idempotency_in_progress` with `Retry-After: 1`.
6. **What is stored.** Only success (2xx: 201 and the 202 of a role grant that became a request). Any other answer, a 5xx, or a panic releases the key (the row is deleted), so a retry runs again: the handler's transaction rolled back and nothing was created.
7. **Sensitive answers are never stored in clear.** The status is plain; the headers and body are sealed with the API's field cipher (AES-256-GCM envelope, D4), with the company, person, operation and key as associated data, for every operation whatever its sensitivity. A sealed answer copied to another row does not open.
8. **Lease and expiry.** The in-flight lease is 5 minutes: a reservation left by a process that died is taken over by a retry with the same fingerprint after it. A key lives 24 hours from first use; after that the same key starts afresh. Cleanup: each reservation deletes up to 100 expired rows of the caller's company (a definer function limited to expired rows); there is no scheduler yet.
9. **Not atomic with the handler.** The answer is stored in its own transaction after the handler commits. If the process dies between the two, a retry after the lease runs again (recorded as a limitation).
10. **Where it runs.** An HTTP middleware on the generated routes, inside the contract's body validation (so an invalid body never reserves a key), for every operation whose contract declares the header. A request with no session cookie, a bad CSRF token or a dead session passes straight to the handler, which refuses it as before; nothing is reserved. Replays and the store's refusals count against the per-session write limit (`standard-write`); a new request is counted by its handler, once.
11. **Replays are not re-audited.** A replay returns what the same person already received, to a live session of that person. A permission removed within the 24 hours does not stop the replay of an answer already given (accepted residual, recorded).
12. **Operations covered:** the 40 tenant operations that declare the header: createBranch, createDepartment, createDesignation, createHolidayCalendar, addHoliday, grantUserRole, createEmployee, changeEmployeePosition, addEmployeeBankAccount, attachEmployeeDocument, attachMyDocument, createUpload, createLeaveType, applyForLeave, adjustLeaveBalance, punchMyAttendance, requestAttendanceCorrection, addTimesheetEntry, createSalaryComponent, createSalaryStructure, submitMyTaxProof, requestMyLoan, submitMyReimbursement, createClaimType, createAnnouncement, createOnboarding, resignMyExit, startExit, createTicket, createPayrollRun, addPayrollRunVariable, createSettlement, createEmployeeSalary, createAssetRequest, createAsset, createClient, createProject, createAssignment, setAssignmentRate and startAuditExport. **Not covered:** `createTenant` (platform zone; a platform administrator has no company or tenant user), recorded as a limitation.
13. **Contract.** The parameter's description names the replay header, 409 and the 24 hours. The six operations without a 409 (createUpload, addEmployeeBankAccount, createAnnouncement, createOnboarding, createTicket, startAuditExport) gain the shared 409 response (additive). docs/api/README.md and ERRORS.md name `idempotency_in_progress`.
14. **Web client.** The shared client (`packages/api-client`) remembers the key of a request whose outcome is unknown (network failure, 5xx, or 409 `idempotency_in_progress`) by method, URL and body, and sends it again when the same request is retried, replacing the new key the screen generated. Any other answer forgets it. Entries last 12 hours, at most 50. The user's retry (pressing Save again) is the only retry; there is no automatic one.

**Tests, red first.** `db/tests/85_idempotency.sql` (shape, privileges, policies, begin/complete/release outcomes, expiry, another person and company) fails at migration 60; Go integration tests in `internal/authn` (replay returns the same ID with no second row; another body is 422; another person's and another company's same key are independent; in flight is 409; an expired key starts afresh; a failed create is not stored; the stored answer is sealed); Vitest for the client middleware.

## IMP-136 as built: notification screens (2026-12-15)

A subagent built this unit on IMP-135's API (`ca13223`), test-first: each component's Vitest file was run failing (module missing) before its code; the dashboard card's and the changed texts' tests were changed first and seen failing (1 and 7 failures) before the code. Design: `DESIGN_SPEC_NOTIFICATIONS.md`. The code is in `apps/web/features/notifications/`.

- **Bell** (`notification-bell.tsx`; Notifications.dc.html L1002): the 32px ghost link to `/notifications`, named "Notifications, {n} unread" (and its tooltip), with the design's primary dot only while something is unread. It reads `GET /me/notifications/unread-count` on mount, every 60 seconds while the page is visible, on window focus, when the page becomes visible again, and when a screen marks notifications read (`acube:notifications-changed`); never while hidden (the timer stops), and never two reads at once. No popover, as the design.
- **Notifications page** (`notifications-page.tsx`, `/notifications`; L1068-1112): h1 "Notifications", the design's subtitle, "Preferences" (to My profile › Notifications) and "Mark all as read". One card with the tablist "Filter": All, Unread (with the real unread count), Approvals, Payroll, System, Announcements and Help desk (all seven fit the wrapping tab bar, so no chips); arrows, Home and End move and choose. Rows grouped Today, Yesterday and Earlier in the company's time zone, in the API's order, with the category tile, the title, an unread dot with "Unread" for screen readers, the time ("10:05", "Yesterday, 17:42", "27 Nov", with the year when not this year), the call to action named after where it leads ("View leave", "Review", "View payslips", … else "Open"), which also marks it read, and "Mark as read" while unread. A link that would leave the site is never offered (`safePath`). "Mark all as read" marks the tab's category only when a category tab is chosen ("Mark all as read in Payroll"), and says "{n} notification(s) marked as read" (pluralised; "Nothing was unread"). "Show more" pages with the cursor. States: skeleton rows, "You're all caught up" / "New notifications will appear here." (every tab), an error with "Try again", a sentence for a failed mark.
- **Dashboard card** (`dashboard.tsx`; Main.dc.html L1204-1214): "Recent notifications" with the note "Last 7 days" and "View all"; up to four from the last seven company days; the dot primary while unread; "Today, 10:05", "Yesterday" or "27 Nov"; opening one marks it read.
- **My profile › Notifications** (`notification-preferences.tsx`, `/me/profile/notifications`, a new profile section tab): a table per category with In app (on, locked) and Email (a switch saved at once, put back with a sentence if refused, "Payroll emails turned off"), and a locked "Security and sign-in · Required" row: security alerts, invitations, password resets and exit decisions are always sent.
- **Settings › Notifications** (`notification-settings.tsx`, `/admin/settings/notifications`; Settings.dc.html L2153-2160): the company's email switch per category ("Email for {category}"), saved together from a sticky bar (Discard, Save changes, only the changed categories sent; a warning before leaving with unsaved changes); "Outgoing email" shows "Console (demo)" or "Not configured" from `outgoingEmail.delivery`, never "Connected", with a sentence each, and "Edit email templates".
- **Settings › Email templates** (`email-templates.tsx`, `/admin/settings/email-templates`; Integrations.dc.html L1185-1337): the library ("Email templates", "Sent by the portal", the count, "Search templates", the API's groups with counts, each email with its trigger or "Turned off · not sent" and Off / Mandatory tags, "{n} of {total} emails on"); the editor with the On/Off switch (locked on for a mandatory email, "This email is mandatory and can't be turned off."; toasts "{name} turned off/on" with the design's words), the "This email is turned off" bar with "Turn on", Preview and Edit tabs, "Highlight placeholders", the preview (subject and opening line with the fictional sample Divya, the company's name and a sample link, highlighted; then the fixed body), and the form: Subject, Opening line, the three placeholder chips (inserted at the cursor of the last field used), Reset to default, Discard changes and Save ("{name} saved" / "Used for every email from now on."). Drafts are kept per template while switching. The client checks what the API checks (only `{first_name}`, `{company}`, `{link}`; a subject is one line; 150 and 1,000 characters) and focuses the first wrong field; a 422 from the API lands on its field.
- **Settings tabs:** Security, Notifications and Email templates (`TabLinks`), shown to all-branch `organization.settings.manage` holders (`holdsForAllBranches`); the two new pages show "You don't have access to …" otherwise. The API checks again.
- **Refusals:** `notificationRefusal` has a sentence for every 422 of the notification endpoints: `/category` and `/email|categories/{i}/category` unknown, `/data/{i}/enabled` mandatory, `/data/{i}/channel` per_category, `/data/{i}/notificationType` and `/templates/{i}/notificationType` unknown, `/templates/{i}/enabled` mandatory, `/templates/{i}/subject|intro` required, too_short, placeholder, line_break and too_long; a 403 says the all-branch settings permission is needed.
- **Removed:** `features/activity/notifications.tsx` (the S4 bell, inbox and security-only preferences) and its tests in `activity.test.tsx`; their behaviour (unread count, safe links, mark read, paging, empty states, locked preferences) is covered by the new tests. `activity-client.ts` keeps only the audit log's calls; `HeaderBell` now renders the new bell. The mock e2e moved from `activity-pages.spec.ts` to `notifications-pages.spec.ts`; `e2e/real-api/activity.spec.ts` now checks the preferences in My profile.
- **Texts that promised a notification or an email (point 9).** The code had six such texts (the design's ~40 are mostly not built); each now says what IMP-135 sends:
  1. Announcements subtitle (`hr-announcements.tsx`): "… They appear on the dashboard and in notifications." → "… They appear on the dashboard, and publishing one now also notifies its readers." (a post that comes out on its own at its scheduled time is not notified, IMP-135).
  2. Announcement drawer: "Shows on the dashboard and as a notification" → "Shows on the dashboard. Publishing now also sends a notification."
  3. "Also send by email" gains the hint "With the notification, where email delivery is set up." (no deployed process sends email; the demo prints to the console).
  4. Joiner form: switch "Send the welcome email" → "Request the welcome email"; hint "To their personal email, with their checklist. It is recorded now and goes out once email delivery is set up." → "Recorded for now: the email to their personal address isn't sent yet. A joiner who can already sign in gets a notification."; button "Add and send welcome email" → "Add and request welcome email"; toast "Welcome email requested for {email}; it goes out once email delivery is set up." → "Welcome requested for {email}. The email to their personal address isn't sent yet; a joiner who can sign in gets a notification." (IMP-135 notifies the joiner's account only; the real-API onboarding journey's selector follows the new switch name).
  5. Onboarding reminder (page and sheet): "The email with their pending items goes out once email delivery is set up." → "A joiner who can sign in gets a notification; nothing is emailed to their personal address yet." (shared `REMINDED`).
  6. Help desk reply and question (`ticket-sheet.tsx`): "It is recorded on the ticket; notifications are not sent yet." → a handler's reply or question: "{first} gets a notification."; the requester's reply: "The help desk gets a notification." (helpdesk.go: requester; assignee, else the team).
  Checked and kept, because IMP-135 does it: "so your manager and HR are notified" (My profile › Separation; `exit.resignation_submitted`), "Sent to your manager with a copy to HR". Not promises of a notification: "Sent to IT: …" (an asset request reaches IT's queue), "Invitation sent to {email}" (the invitation email, unchanged), the sign-in pages' reset and invitation words. The S4 preferences note "Email delivery arrives later." went with the old component. Stale comments saying nothing is sent were corrected (help desk, onboarding, joiner form, separation).
- **Deviations from the design (IMP-074 rule; recorded):**
  - Tab counts: only Unread shows a count (the API's unread count); the design counts every tab over one page of sample data, which a paged API cannot.
  - Two more tabs, Announcements and Help desk (the API's categories), and paging with "Show more"; the design draws one page.
  - Category tones for Announcements (warning) and Help desk (info), which the design does not have; icons per category, not per item.
  - Calls to action are named by the link, not per item ("Read and acknowledge" etc. would need data the notification does not carry).
  - Preferences: the design draws no section in Profile; it is a project addition (spec point 3). The superadmin's "Preferences → Settings" link is not followed: everyone's goes to their profile.
  - Settings: only the five category email switches; the design's "In-app notifications" switch is not built (in-app is always on), nor "Daily digest", "Email when payslips are released" or "Timesheet reminders" (no scheduled sends). "Outgoing email · Connected · mail.acubetechnologies.in · Manage" becomes "Console (demo)" or "Not configured" (KL-28). The design's side navigation becomes tabs.
  - Email templates sit under Settings, because there is no Integrations page (row 15-04 `/admin/integrations` is not built); the permission is all-branch `organization.settings.manage` (matrix L85), not super admin. Only the subject and the opening line are editable over a fixed body (security: no data in emails); no "Design" choice (one design, X-25), no Desktop/Mobile preview size, no "Send test" (no endpoint), no "Turn all off/on", no button label or sender fields; the preview's sender reads "ACUBE for {company}", not "ACUBE People Team". "Reset to default" and "Discard changes" are additions.
  - The design's "1 notifications" is pluralised.
- **Mock data** (`e2e/mock-api.mjs`): twelve notifications across all five categories and the three day groups, six unread, the longest title and body, a link to another site, 128 unread; preferences with Announcements email off; company settings with Help desk off, nine templates in five groups (one edited with a long intro, one off, one mandatory), delivery console. The mock filters the list by `category` and `unreadOnly`.
- **Real-API journey** (`e2e/real-api/notifications.spec.ts`; written, not run here: the other unit's migration was in progress): the administrator adds a leave type; Asha A (desktop, tenant A) or Bala B (mobile, tenant B) applies for one day and notes the bell; the administrator approves; the requester's bell count rises; the "Your leave request was approved" notification in Today opens `/leave`, where the request shows Approved; the count then falls. It uses only `apitest.SeedBrowser` users already used by `leave.spec.ts`.
- **Codex review (read-only).** No Critical or High. Medium 1: "Show more" could be pressed again while a page was loading (duplicate rows) and a page could land after the tab changed; fixed RED first (one page at a time, a busy button, and a page for a tab no longer shown is dropped). Medium 2: "Mark all as read" stayed disabled on All and Unread when the count failed although unread rows showed; fixed RED first (the visible rows count too). Low: the opening line's `line_break` refusal (a tab) said "a subject is one line"; fixed RED first ("Remove the tab from the opening line."; the client allows line breaks there, as the API does).

## IMP-123 as built: the idempotency store for create operations (2026-12-15)

A subagent built this unit to the spec above, test-first: `db/tests/85_idempotency.sql` failed at migration 60 (only that file: `relation "public.idempotency_keys" does not exist`) and passes at 61; `TestIdempotencyKeyReplaysACreate` and `TestIdempotencyKeyStoresOnlySuccess` (`internal/authn`) and `packages/api-client/test/idempotency.test.ts` (14 cases, all failing before `src/idempotency.ts` existed) pass.

- **Migration `00061_idempotency.sql`.** `idempotency_keys` (primary key company, person, operation, key; fingerprint SHA-256; `in_progress` with a 5-minute lease or `completed` with a 2xx status and the sealed answer; 24 hours; CHECKs on key format, fingerprint length, status shape and a 2 MiB cap). Row-level security: `tenant_isolation` plus the restrictive `idempotency_keys_own` (the bound person only). `acube_app` has SELECT, DELETE and column INSERT/UPDATE, no TRUNCATE; the platform and sign-in roles nothing. Functions: `idempotency_begin`, `idempotency_complete`, `idempotency_release` and `idempotency_check` (invoker, so both policies apply to them) and `idempotency_sweep` (definer, expired keys of the bound company only, 100 per call). Catalogue fingerprint `369 86a213de5fda3524abe4355a2c0376ed` (without the five: still `364 12a9a0d286e03ceb1df60ec9a3848ea9`).
- **Middleware** `authn.(*Handlers).Idempotency` (`internal/authn/idempotency.go`), installed by `api.Routes` for any server implementing `api.IdempotencyStore` (the composed API does; asserted in `serve.go`), inside the contract body check. The contract (`contract.IdempotentOperation`) names the 41 operations declaring the header; `createTenant` passes through because a platform session binds no tenant session (recorded).
- **Problems:** `422 idempotency_key_reused`, `409 idempotency_in_progress` (`Retry-After: 1`), `422 validation_failed` with pointer `Idempotency-Key` for a bad key; replays carry `Idempotency-Replayed: true`. Replays and the store's refusals count against `standard-write`.
- **Contract:** the parameter's `minLength` 8 → 1 and a fuller description; 409 added to createUpload, addEmployeeBankAccount, createAnnouncement, createOnboarding, createTicket and startAuditExport. Not breaking (oasdiff). docs/api/README.md and ERRORS.md updated.
- **Web client:** `packages/api-client/src/idempotency.ts`, an openapi-fetch middleware in `createApiClient`: the key of a request with an unknown outcome (no answer, 5xx, 409 `idempotency_in_progress`) is remembered by method, URL and body and replaces the screen's fresh key on the retry; any other answer forgets it; 12 hours, 50 entries, one memory per tab. No screen changed.
- **Residuals (KL-114):** not atomic with the handler's transaction (a crash between the two lets a retry after the lease run again); a session that ends between reservation and completion leaves the key in flight until the lease; `createTenant` not covered; a permission removed within 24 hours does not stop the replay of an answer already given; no scheduler, so expired keys of a company that sends no more keyed requests stay.
- **Flaky `TestPayrollRunLifecycle`.** Its check `strings.Contains(logs, "95133")` matched by chance: slog's JSON time has a microsecond fraction (e.g. `…:51.951339+05:30` contains `95133`). `apitest.MentionsNumber` matches a value only as a number of its own (not inside a longer number, an identifier or after a `.`), and still catches `"net":95133`, `"95133.00"`, `net=95133`. `TestMentionsNumber` shows the old substring check flagging the time sample and the new one not, and every real-amount form caught. The three payroll log checks use `e.LogsMention`. The same chance exists, smaller, for the six-digit TOTP code check in `authn/twostep_integration_test.go` (package-internal, cannot use apitest); recorded, not changed.
- **Codex review (read-only).** Isolation, outcomes and concurrency, security, middleware order and the client: no findings. One Medium: `MentionsNumber` would miss `95133.00`; not reproduced (a `.` is refused only before the number; `TestMentionsNumber` asserts that case and passes); recorded, no change.
- **Test fixes from the new rules (not weakened):** `TestTaxProofs` reused one key for different bodies (now one key per submission, as a screen sends); the demo document seed used file names with spaces as keys (now hyphenated).

## IMP-129 as built: the platform API, first enrolment and overview (2026-12-16)

A subagent built this unit to the spec above, test-first. `db/tests/86_platform.sql` failed at migration 61 and passes at 62; with the platform zone not wired, `internal/platformadmin`'s integration tests failed with every platform operation answering 404 (sign-in included), and pass once it is.

- **Migration `00062_platform.sql`.** E10 (r5 Part C): `app.platform_start_totp_enrolment` returns a typed outcome (`ok`, `invalid_code`, `locked`, `confirmed`, `no_session`) and the lock's end; the code is in the request body, a wrong, empty or missing code is counted through `app.platform_otp_failure` (D22: 3 attempts, then 15 minutes) and audited (`platform.totp_enrolment_failed`, the reason and attempts left only); a locked attempt is audited, not counted, and the code is not checked; a correct code binds the enrolment to its session (`platform_users.totp_enrolment_session_id`), and only that session, with no lock, may confirm. `app.platform_pending_totp` gives the bound session its pending secret. Failure audits use the contract names (`platform.sign_in_failed`, `platform.two_step_failed`). `app.platform_touch_session` extends the idle expiry once more than half the window has passed, never past the absolute end. Reads for verified sessions: `app.platform_get_tenant`, `app.platform_overview`, `app.platform_security_posture`; `app.platform_list_audit_events` gains the admin's display name and the company's name. Catalogue fingerprint `374 10768790de6f7c2954a84b0c8ddf678a`.
- **API** (`internal/platformadmin`, embedded in `serve.API` as `PlatformZone`; `platform/db/platform.go`). Sign-in, session, sign-out, two-step (TOTP and recovery code), the first enrolment (start, confirm), recovery-code regeneration, tenants (list, get, create with its first admin, suspend and reactivate with a reason), the first-admin re-issue, the audit log and the new `GET /platform/overview`. Its own cookie `__Host-acube_platform_session` and CSRF token; a tenant session is never read on `/platform/*` and the platform cookie never on a tenant path (tested both ways). Guard order: cookie, session (401 and the cookie cleared), CSRF (403), two-step verified (401), the per-session limit, then the activity touch. The TOTP secret is sealed with the field cipher under `identity.PlatformTOTPSecretContext(adminID)`. Start, confirm and regenerate answer `Cache-Control: no-store`.
- **Problems:** `429 two_step_locked` with `Retry-After` (U-11); `422 enrolment_code_invalid`; `409 two_step_already_enabled`, `two_step_already_verified`, `two_step_not_enrolled`; `409 tenant_identifier_taken` with the pointer `/slug` or `/employeeIdPrefix`; `409 tenant_not_created` (another unique conflict, or the database refused the first admin); `409 no_change` on a suspend of a suspended company or the reverse; `409 reissue_not_available`.
- **Rate limits:** sign-in per identifier and failed per address; two-step failed per address (failures only) and enrolment per session (10 an hour, every request), the approved P3 values (A8); `standard-read` and `standard-write` per platform session.
- **Defaults taken** (BUSINESS_RULE_DECISIONS, provisional): U-4 (a lockout does not end the session), U-5 (wrong confirmation codes counted and locked), U-10 (every outcome committed), U-11 (`Retry-After` on the lock). Not new: P3 (A8) and `first_admin_reissue_min_seconds` = 3,600 (A14), both approved on 2026-12-10; the spec's "provisional" for them was out of date.
- **Deviations (IMP-074 and the spec):**
  1. The re-issue takes no reason: the contract operation has no body and the database function no reason parameter. The audit row names the company.
  2. The overview also returns, per company, `firstAdminPending` and `reissueAvailableAt` (the Companies screen needs them), and the totals are summed in Go from the per-company rows. It returns the latest 6 platform events.
  3. Audit events gain `targetTenantName` (the company record's name; never a person).
  4. The second-admin and suspension requests are not served: no contract operations yet (KL-116). The overview counts the open ones.
  5. The idempotency middleware skips `/platform/` paths, so a `createTenant` sent with an `Idempotency-Key` by a browser that also holds a company session stores nothing under that session. A platform retry cannot create a second company: the unique address name and prefix answer 409 (KL-114 corrected).
  6. The first re-issue is allowed at once (no earlier re-issue); the interval applies between re-issues.
- **Seed.** `apitest.SeedPlatform`: two fictional platform admins (one with an authenticator, one with an unused enrolment code) and, for the demo, three fictional companies created through the API (one with its first admin pending, one suspended, one with an active admin). `docs/development/LOCAL_DEMO.md` lists the sign-ins.
- **Codex review (read-only).** No Critical, High or Low findings; two Medium.
  1. *A wrong code recorded while the lock holds was counted and extended the lock* (a concurrent request that passed the earlier lock check). Reproduced RED in `86_platform.sql` ("expected 3 true, got 4 false"); fixed: `app.platform_record_two_step_failure` reads the lock under the row lock and, while it holds, audits the attempt (`locked: true`) without counting it or moving the lock's end. The concurrent request still answers as a wrong code, not 429 (recorded).
  2. *The platform audit returns the suspension and reactivation reasons, free text that could name a company's person.* Assessed: the reason is typed by a platform admin and read only by platform admins (00009 stores it by design; no company data crosses to the platform), and the audit screen does not show details. Mitigated in IMP-130: the reason field says not to include anyone's name or contact details. Not changed in the API.

## IMP-130 as built: the platform admin zone (2026-12-16)

A subagent built this unit to the spec above, test-first: the five new Vitest files under `apps/web/features/platform/` and the `zoneCookies` cases in `features/session/api-forward.test.ts` failed first (the modules did not exist; `zoneCookies is not a function`), and pass.

- **Routes.** `/platform/sign-in` (a verified platform session goes to `/platform`; an unverified one resumes at two-step or the first set-up), and the `(zone)` group: `/platform` (overview), `/platform/companies`, `/platform/audit` and a catch-all 404. The zone layout reads the platform session on the server with the platform cookie only (`read-platform-session.ts`, `platform-session.ts`): no session or an unverified one goes to the platform sign-in, an unreachable API to `/unavailable`. Its own shell (`platform-shell.tsx`): exactly three navigation items (Overview, Companies, Audit log), the admin's name, and a session dialog with the limits, recovery-code regeneration and sign-out. No company switcher, "View as" or support banner (X-23).
- **Zone cookies.** `proxy.ts` forwards each API call with only its zone's session cookie (`zoneCookies`): a `/api/v1/platform/*` call never carries `__Host-acube_session`, any other call never `__Host-acube_platform_session` (X-14). The page loaders use `usePlatformLoad`, which sends a 401 to the platform sign-in, not the company one.
- **Screens** (SuperAdmin.dc.html and Companies.dc.html under the overrides):
  - Sign-in (16-05-c1): email and password; two-step with the authenticator or a recovery code; the first set-up with the operator's enrolment code, the key grouped in fours and an `otpauth` link, the confirmation code, then the recovery codes once. Only sign-out is offered until verified; a failed sign-out keeps the step and says so.
  - Overview: key figures, the company health table (status, employees, active users, last sign-in day, open requests; no names or addresses, PLAT-004 and PLAT-006), "Needs your attention" derived from those counts, the platform's own security posture and the latest platform activity.
  - Companies: counts, search, the status segment All, Active, Suspended (no "Trial", BR-PLAT-001), table or cards; the add-company drawer (name, legal name, address name and prefix generated from the name until edited, time zone, the first administrator's name and email; the invitation is emailed and never shown); the company sheet with Overview and Settings tabs only (no billing, X-24; no branding, X-25), re-issue while the first administrator is pending, and suspend or reactivate with a required reason, applied when the server confirms.
  - Audit log (15-06-c1): time, platform admin, action in words and code, company; "Show more" pages; never a company's users.
- **Deviations (IMP-074):** the design's "View as", plan, trial, billing and branding are not built (X-23, BR-PLAT-001, X-24, X-25); the company sheet has no activity tab (the platform audit has no per-company filter yet); the reason is asked for suspend and reactivate only (the re-issue operation takes none, IMP-129); the audit log has no filters (the contract has none).
- **API fixes found by this unit's tests (IMP-129 code, test-first):**
  1. A page of 100 (the zone's size) returned nothing: the database functions accept at most 100 rows and the handler asked for 101. `TestPlatformCompanies` failed ("limit 100: 0 of 3"); now one row more is asked only below 100.
  2. After a full page of 100 a one-row probe decides whether a cursor is given, so "Show more" never leads to an empty page (Codex). RED: "exactly 100 events: 100, cursor …".
  3. A company created on the Companies page showed its first administrator as active until reload; it is now recorded as invited (Vitest RED, then the real-API journey).
- **Layout fix:** on phones the companies table's visually hidden "Actions" header (absolutely positioned) escaped its scroller and widened the layout to 722 px; the table scrollers are now positioned, focusable regions. The mock e2e now checks the layout width (RED: "Expected 390, Received 722").
- **Codex review (read-only).** No Critical, High or Low findings; two Medium, both fixed test-first: sign-out ignored a failed API call and showed the password step over a session still open (Vitest RED, then fixed), and the empty page after exactly 100 rows (above).

## IMP-133 as built: the client directory and project setup API (2026-12-16)

Built to the spec above (IMP-133 and IMP-134), test-first. `ACUBE_MIGRATE_TO=62 bash db/scripts/test.sh` failed only `87_client_directory.sql`. The four new Go integration tests failed against the HEAD code: the contract refused the new fields and paths with 422. **Lapse:** the handler code was written before that run, so RED was shown by running the tests in a temporary worktree at HEAD (since removed). Every later fix was RED first.

- **Migration 00063** (`00063_client_directory.sql`):
  - **Clients gain** `industry`, `city`, `contact_name`, `contact_role`, `contact_email` (at most 254 characters, one `@`, a dot in the domain), `contact_phone` (`+` and 6 to 24 digits, spaces, brackets or hyphens) and `billing_address` (1 to 1,000 characters). The text fields are trimmed and length-checked. Only these columns gain UPDATE; the code stays fixed.
  - **Projects gain** `warn_at_percent` (1 to 100, default 80) and `external_key` (`^[A-Z][A-Z0-9_]{1,9}$`, unique per company). Both are updatable.
  - **`app.project_hour_totals()`** gives each project's approved, approved-billable and submitted (pending) hours. **`app.project_hour_series(grain, from, to)`** gives approved and pending hours by week or month; it refuses a bad grain, a reversed range or one over 731 days (22023). Both are definer functions: the timesheet RLS hides other people's entries (00026), so the functions apply the scope themselves. They cover the caller's company only, and projects the caller covers with `projects.master.view` or `.manage`: all scope, or the projects they manage (00022). `search_path` is pinned; EXECUTE goes to `acube_app` only. Billable hours follow the assignment in force on the work date.
  - Down is local-test-only (ACB04 guard).
  - The catalogue fingerprint is now `376 eb963750c27095c9998d456a96522375`.
- **Contract and endpoints.**
  - `Client` gains the seven fields (nullable) and `approvedHours`. On `ClientCreate` only the name is required: a code left out is generated (`codeFrom`: capitals and digits, runs joined by hyphens, at most 20 characters, "CLIENT" when nothing is left; `freeCode` adds -2 to -99). `ClientPatch` follows PATCH semantics (only sent fields change; null clears). The client operations are now `personal` sensitivity.
  - `Project`, `ProjectCreate` and `ProjectPatch` gain `warnAtPercent` and `externalKey`; `Project` gains `approvedHours`. A taken key answers 409 `duplicate_external_key`: it is checked first, and the constraint is the backstop. 422 pointers: `/warnAtPercent`, `/externalKey`, and each client field.
  - `Assignment.project` gains its `client`.
  - **`GET /assignments`** (`listAssignments`) needs `projects.assignments.view`. It filters by `projectId`, `clientId`, `employeeId`, `status` (current, upcoming, ended, ending_soon against the company's today) and a `from`/`to` overlap, newest start first, with a cursor. A reversed range answers 422 `/to`; an unknown status answers 422 `/status`. The caller sees the projects they cover with `.view` or `.manage` (all or project scope), and their direct reports' assignments within the branches their grant covers (team).
  - **`GET /project-hours`** (`getProjectHours`) needs `projects.master.view`. `grain`, `from` and `to` are required, `projectId` optional; 422 at `/grain` or `/to`.
- **Demo seed:** fictional client contacts (example.com), industries, cities, addresses and external keys NWP, BPT and HRMS. The browser seed is unchanged.
- **Data dictionary:** `clients` is classified Personal (the contact's name, role, email and phone; the rest is Internal).
- **Defaults** (BUSINESS_RULE_DECISIONS, "Client directory and project setup"): warn at 80%; ending soon within 30 days; the key format; the generated client code; hours as approved and submitted weeks.
- **Deviations (IMP-074):**
  - The spec says the client code "stays editable". It is editable in the form until saving and fixed afterwards: the code is the client's reference, as project and employee codes are.
  - A project-scope reader's client hours count only their own projects.
  - "Planned" hours and a per-project timesheet approver are not built (spec points 4 and 5).
  - 0% allocations stay impossible (point 8).
- **Codex review (read-only):**
  - **High:** the team clause showed a direct report's assignments outside the branches the caller's `projects.assignments.view` grant covers. Fixed RED first: `TestListAssignments` failed with "a report outside the grant's branches: P2:Asha A,…". The team clause now also needs `app.bound_user_covers_employee`, on `GET /assignments` and on the project's own list.
  - **Medium:** the data dictionary classified `clients` as Internal. Fixed RED first: a new unittest failed on "Internal (…)", and `clients` is now Personal.
  - No Critical or Low findings.
- **Not built:** KL-87 (updated).

## IMP-134 as built: the client directory screens (2026-12-16)

Built to the IMP-133 and IMP-134 spec (2026-12-15), test-first. `features/projects/directory-logic.test.ts` and `directory.test.tsx` failed first: their modules did not exist ("Failed to resolve import ./directory-logic", "./directory").

- **`/projects`** (`app/(app)/projects/page.tsx`) shows the directory (`features/projects/directory.tsx`, Clients.dc.html):
  - **Header and tabs.** "Clients & projects" with the design's description. The tabs are Projects, Clients and Assignments, each with its count; Assignments shows only with `projects.assignments.view`. The actions are New project (`projects.master.manage`, Projects tab), Add client (Clients tab) and either Assign people (`projects.assignments.manage`) or **Request assignment change** for everyone else.
  - **Projects.** Search, a status segment (All, Active, On hold, Closed, with counts) and a table or card view. Each row shows:
    - the project and its client;
    - the manager, or "No manager";
    - the timeline: a bar plus the design's sub-line ("About a month left", "24 days left", "Starts in 2 months", "Ended 27 Nov 2026", "Ongoing");
    - hours against the budget: the percentage, approved / budgeted hours and a meter, warning from the project's warn-at and red over 100%; without a budget, "… h logged · No budget set";
    - the team, as up to three initials and a count, or "Not staffed";
    - the status.
    `?q=` presets the search; the clients' "View projects" link uses it.
  - **The project sheet.** A drawer with:
    - **Overview:** "Budget nearly used" or "Over budget", the details (client, code, Jira key, manager, dates, billing, description) and the budget (budgeted, approved, remaining or over by, warn at, meter).
    - **Hours:** last week (approved plus submitted), 12 weeks approved, awaiting approval, and a 12-week bar chart of approved and submitted hours, labelled for screen readers. The data comes from `GET /project-hours`.
    - **Team:** each person's role, share, state and what is left.
    - **Actions:** Assign people and Edit project (by permission), and "Billing and rates" to the project's page, which keeps assignments' rates.
  - **The project form, in three steps.** Details (name, client, code made from the name until edited, Jira key, description, billing type); Schedule & budget (dates, budgeted hours, warn at); People (project manager). A step with errors is marked "has errors", and the first field in error opens and takes focus. API refusals land on their fields: 409 `duplicate_code` and `duplicate_external_key` become sentences. Editing fixes the client, the code and the start date, and adds the status.
  - **Clients.** Search; a table of the client (industry · city), the primary contact (role · phone), the active projects, the approved hours with a six-month line and the trend against the month before ("▼ 4% vs Oct"), the status, "View projects" and Edit. The client form has Company (name, code made from the name, industry, city), Primary contact (name, role, email, phone, each checked) and Address; editing adds the status. An empty field clears the value.
  - **Assignments.** Search, a segment (All, Current, Ending in 30 days, Upcoming, Ended, with counts) and a table of the person and role, the project and client, the share ("Full time" at 100%, else "Part time"), the dates with a bar and what is left ("Ended · time can't be logged"), and the state. Change (with the record's version) for those who may; Reassign on ended rows.
  - **Assign people:** person, project, role, share (25, 50, 75 or 100%), billing (from the project, editable), from and to. **Request an assignment change:** the same choices, sent as a help desk ticket in the HR queue (priority normal) naming the person, project, share and dates.
  - Every create sends an Idempotency-Key; every change sends If-Match. Successes show a message on the page and reload the lists.
- **Retired:** `ProjectsPanel` and `ClientsPanel` (`projects.tsx`) and their two Vitest blocks. The directory and `directory.test.tsx` replace them; `ProjectDialog` stays for a project's page.
- **Deviations (IMP-074):**
  - A new project is not billable unless chosen. The design defaults to "Billable"; the owner's decision of 2026-12-05 wins.
  - The design's "Planned" status, its "Timesheet approver" and the "Email the project manager" and "Assign people right after" switches are not built. A new project starts active.
  - A project manager is optional (the design requires one; the API allows none).
  - "h / week" under a share needs a working week, which is not decided, so the screen shows Full time or Part time.
  - The design's 0% "Not allocated" rows are not shown (IMP-133).
  - The design's per-row menus (call, archive) are not built: archive is Edit, status Closed or Inactive.
  - The clients table shows all approved hours with the six-month line, where the design labels its column "Jun–Nov".
  - The request goes to the HR queue, the spec's stated default. The spec's "IT queue when the person has one" is not built: no endpoint tells the screen whether the company staffs an IT queue (Codex raised this as Medium; assessed and kept, recorded here).
  - The card view is offered for projects only.
- **Lapses and RED.** The component tests were written first, but the first run was after part of the code existed, so RED is shown by the module-resolution failures above, not by assertion failures. The Codex fixes were RED first (six tests failed for the expected reasons; see the evidence). The real-API timesheets and activity journeys, which created clients and projects through the retired panels, were moved to the directory's forms.
- **Defaults** (BUSINESS_RULE_DECISIONS, "Client directory screens"): requests go to the HR queue at normal priority; a project ending within 30 days shows its days left in the warning colour, as assignments do; the clients' trend compares the last complete month with the one before over six months; the hours chart covers 12 weeks.
- **Codex review (read-only):**
  - **High:** Add client and Edit were offered to anyone holding `projects.master.manage`, though the API refuses a branch-limited grant. Fixed RED first: `directoryCan` (from the session's grants) gives client changes only to all-branch holders, and the page uses it.
  - **Medium:** an assignment change's every 409 was described as an overlap. Fixed RED first: only `overlapping_assignment` is; others get the general sentence (412 already had its own).
  - **Medium:** "every page" stopped after 20 pages and returned what it had. Fixed RED first: it reads up to 100 pages and fails beyond that rather than show part of a list.
  - **Medium:** a failed hours load showed no trend without saying so. Fixed RED first: the clients' footer says "The monthly trend could not be loaded." (Codex also said client and assignment failures were hidden; they already showed an error with Try again.)
  - **Medium:** the chart's text gave only the total and the peak week. Fixed RED first: a visually hidden table "Hours by week" gives both series week by week.
  - **Medium:** the request queue: kept, see the deviations.
  - **Low:** "ending soon" on the timeline was 31 days, not 30. Fixed with a boundary test.
  - **Low:** no test of a branch-scoped project manager on the clients tab. Added.
- **Not built:** KL-87 (updated).

## IMP-131 as built: the project manager dashboard API (2026-12-16)

Built to the IMP-131 and IMP-132 spec (2026-12-15), test-first. `ACUBE_MIGRATE_TO=63 bash db/scripts/test.sh` failed only `88_pm_dashboard.sql` (98 other files passed). `TestPmDashboard` and `TestProjectSettings` failed with the handlers set aside (404 on `/api/v1/pm/dashboard` and `/api/v1/project-settings`).

- **Migration `00064_pm_dashboard.sql`:**
  - **`project_settings`**, one row per company: weekly hours (1 to 100, in half hours), a leave day's hours (0.5 to 24, in half hours), the under- and over-utilisation bands (1 to 99 and 101 to 300, under below over) and the approval wait (1 to 30 days). A guard trigger stamps who, when and the version; no delete or truncate. RESTRICTIVE insert and update policies need all-branch `projects.master.manage`.
  - **`app.project_policy(tenant)`** (invoker SQL) gives the company's settings or the provisional defaults, version 0.
  - **`app.pm_team_week(monday)`** (definer, search_path pinned, EXECUTE for `acube_app` only): the people with an assignment that overlaps the week on a project the caller covers (`projects.master.view` or `.manage`, all scope or the projects they manage), each with the week's status ("none" when there is no week), hours only when submitted or approved, and approved leave days on working days (the company's weekly off days, Saturday and Sunday by default; a half day counts 0.5). No leave type, reason or entry. A day that is not a Monday raises 22023.
  - **`app.project_hours_between(from, to)`** (definer, the same protections): approved, billable and pending hours per covered project over at most 731 days.
  - Audit action `project.settings_updated`.
- **`GET /pm/dashboard?week=YYYY-Www`** (`projects.master.view`): the last complete week by default (the company's time zone); this week or one of the 52 before it, else 422 at `/week`.
  - **People**, by name: status, logged hours, available hours (weekly hours less leave days times a leave day's hours, never below zero), leave days, and utilisation when the week is submitted or approved and hours are available.
  - **KPIs:** team size, project count, submitted and not submitted, team utilisation (logged over available of those who submitted), logged and available hours, the caller's pending timesheet approvals and projects at their warn level.
  - **Flags**, in this order: a timesheet missing once the week has ended (for someone with hours available), over the over band, under the under band, a project at its warn level, and an approval waiting longer than the setting.
  - **Trend:** the six weeks to the week asked for, with submitted (approved plus pending), approved and pending hours on the covered projects.
  - **Projects:** covered and not closed, with approved hours to date against the estimate, the share used and the warn flag, the end date and the hours approved in the week's month. **Month:** approved and billable hours on the covered projects (billable only on billable assignments, which corrects the design's total).
  - **Queue:** the caller's own pending timesheet steps, read under their own row security, oldest first, at most 20, with the week, its hours and whole days waiting.
  - Empty lists are `[]`.
- **`GET /project-settings`** (`projects.master.view`) and **`PUT /project-settings`** (all-branch `projects.master.manage`): If-Match (428 without, 412 when stale or malformed), 422 at the field in error, audited. The answer names its source: "Provisional default (IMP-131, owner directive 2026-12-13)" until saved, then "Company setting".
- **Deviations (IMP-074):**
  - The design's KPIs "Approved · Nov / Billable to clients" and "Rejected · Nov" are not served as such. The API gives the month's approved and billable hours separately, and rejected weeks are not counted (a rejected week returns to draft, TIME-005).
  - "Second week in a row", Jira keys in flags, the leave-adjustment info flag and "Median turnaround" need history or entries the spec keeps out; they are not built.
  - Work from home requests are not in the queue: the spec's queue is timesheet steps.
- **Lapses and RED.** The racing test added for the Codex finding passed before the fix too (eight concurrent saves did not hit the window in seven runs), so its RED was not observed; it stays as a guard.
- **Defaults** (BUSINESS_RULE_DECISIONS, "Project manager dashboard"): 40 hours a week; a leave day of 8 hours; under 60% and over 110%; an approval waiting more than 2 days; the last complete week by default and 52 weeks back; utilisation against the whole working week, not the allocation; holidays not deducted; all-branch holders cover every project.
- **Codex review (read-only):**
  - **High:** two first saves from the defaults could both pass the version check (no row to lock) and the later one overwrite the first. Fixed: the write itself checks the version (insert only when no row exists, otherwise update only the version read) and answers 412 when nothing was written. `TestProjectSettingsRace` guards it.
  - No Critical, Medium or Low.
- **Not built:** KL-87 (updated).
## IMP-132 as built: the project manager dashboard screen (2026-12-16)

Built to the IMP-131 and IMP-132 spec (2026-12-15) on `GET /pm/dashboard`, test-first: `pm-logic.test.ts` and `pm-dashboard.test.tsx` failed first because their modules did not exist, and `navigation.test.ts` failed on the missing "Project dashboard" item and `/pm` route.

- **`/pm`** (`app/(app)/pm/page.tsx`, `features/projects/pm-dashboard.tsx`), "Team › Project dashboard" in the menu for `projects.master.view` (icon `ChartNoAxesCombined`); without the code the page says so. `?week=2026-W48` opens a week.
  - **Header** as the design: the company's date, "Team timesheets", who is on which projects (named up to three), Previous and Next week (this week back 52 weeks, as the API allows) and "Review n timesheets" (or "Open approvals") to `/team/approvals`.
  - **KPIs** (labelled "Figures for 23 – 29 Nov"): assigned employees and projects, timesheets waiting for the caller, submitted hours, approved in the month with its billable hours, and projects at their budget warning.
  - **Weekly team utilisation**: each person's bar (full at 120%, the marker at 100%, warning above the over band), the percentage and hours, or "not submitted" with the hours available; the team figure; the settings' source and bands.
  - **Needs your attention**: the API's flags in words, with a budget flag's end date and hours left or over.
  - **Approval trend**: six weeks of submitted and approved bars scaled to the busiest week, pending hours above them, a chart label and a visually hidden table "Hours by week".
  - **Hours against budget**: each project's share with a meter (warning at its warn level), hours of the estimate or "No budget set", the end date, and the month's approved hours split by project with the billable total.
  - **Waiting for your approval**: a table (employee, type, period, hours, days waiting, warning past the setting) in a focusable scroll region; "Open approvals".
  - Loading, error with Try again, and an empty state for each card.
- **Deviations (IMP-074):**
  - KPIs: "Approved · Nov / Billable to clients" shows the month's approved hours with the billable hours beneath (the design counted internal hours as billable); "Rejected · Nov" is replaced by "At budget warning" (rejected weeks return to draft and are not counted).
  - The week can be changed (Previous, Next, `?week=`); the design has no period picker.
  - Avatars use one colour, not the design's hashed palette.
  - The design's leave-adjustment info flag, "Second week in a row", "Median turnaround" and the work from home row in the queue are not built (IMP-131).
  - Project settings have no screen yet: `PUT /project-settings` exists, and the page shows the values and their source.
  - The menu item sits under Team beside Projects; the design makes it a manager's "Dashboard".
- **Codex review (read-only):** one Medium: the KPIs were labelled "This week" and the flags "this week's" while the dashboard shows the last complete week or the one chosen. Fixed RED first: they name the week shown, as do the empty states. No Critical, High or Low.
- **Not built:** KL-87 (updated).
# Next units: implementation specs (draft for IMPLEMENTATION_DECISIONS.md, 2026-12-16)

Written read-only against the working tree of 2026-12-16 (branch `security/threat-model`, HEAD `9dd6872`). Nothing in the repository was changed. IMP-140 to IMP-151 were unused (checked with grep over `.project/`, `docs/` and `apps/`). Every unit's defaults follow the owner's directive of 2026-12-13 ("go with recommended defaults", owner-level included). Each default is recorded under its IMP number, and each design conflict is recorded under IMP-074. Migration numbers are left open. `00062_platform.sql` is already in the working tree, so each unit takes the next free number at build time.

---

## IMP-140 as built: the resource planner API (2026-12-16)

Built to the IMP-140 and IMP-141 spec (2026-12-16), test-first. `ACUBE_MIGRATE_TO=64 bash db/scripts/test.sh` failed `89_resource_planner.sql` with 42883 (the planner functions did not exist). `TestResourcePlanner`, `TestResourcePlannerEdits` and `TestPlannerSettings` failed with 404 before the handlers were served.

- **Migration `00065_resource_planner.sql`:**
  - **`project_settings`** (IMP-131's store, extended as the spec asks) gains the planner thresholds, null until saved: target (1 to 100), over-allocated above (100 to 300) and bench below (1 to 99). They share the row's version, its guard and its all-branch `projects.master.manage` write policies.
  - **`app.planner_policy(tenant)`** (invoker SQL) gives the thresholds or the provisional defaults (85, 100, 50) and the version.
  - **`app.resource_planner_month(month)`** (definer, search_path pinned, EXECUTE for `acube_app` only): the people in the caller's scope for a month with each assignment's weighted percent (percent × the company working days it covers ÷ the month's working days; weekly offs from `leave_settings`, Saturday and Sunday by default; holidays ignored). Each assignment is clipped to the person's joining and exit dates (Codex). All scope (an all-branch grant of `projects.assignments.view` or `.manage`) lists every employee active in the month, every project named; project scope lists the people with an assignment on a project the caller manages and folds their other assignments into one unnamed segment. The designation, branch and department come from the position in force at the month's end (or the exit day). A day other than the first raises 22023; an unbound caller gets nothing.
  - Audit action `project.planner_settings_updated`. Catalogue fingerprint `382 e9d892da13175ed6a4c6145a7d5f05bf`.
- **`GET /resource-planner?month=YYYY-MM&branchId=&departmentId=`** (`projects.assignments.view`, scopes project and all): this month in the company's time zone by default; 12 months either way, else 422 at `/month`. A holder with neither all scope nor a managed project gets 403 (recorded default). Answers the month (start, end, working days), the scope, the thresholds with their source, the KPIs (planned utilisation as the mean of min(100, total), over-allocated and bench counts, people) and the rows by name: employee, designation, joining and exit dates, segments (named projects by name, "other projects" last), the rounded total and both flags, computed on the server on the rounded total. Never a rate. Empty lists are `[]`.
- **`GET /resource-planner/settings`** (as the planner) and **`PUT /resource-planner/settings`** (all-branch `projects.master.manage`): If-Match on the shared project-settings version (428 without, 412 when stale), 422 at the field in error, audited `project.planner_settings_updated` (entity `project_settings`, no ID). The source reads "Provisional default (design Resources.dc.html, illustrative)" until saved, then "Company setting". The write checks the version itself, as IMP-131's does.
- **Seed:** `SeedDemo` gains Arjun on a second project at 20% (120% in all) and Farhan at 25% (bench). `SeedBrowser` gains, in each company, Karthik P (`pm@tenant-x.example`, branch-limited project grants) managing "POS Modernisation", where Arjun P is at 80% and Kavya P at 30%, and Arjun P at 40% on "Warehouse App", which has no manager; Hema HR gains `projects.assignments.view`. `serve/demo_integration_test.go` counts 33 employees.
- **Deviations and defaults (IMP-074):**
  - The thresholds have their own endpoint (`/resource-planner/settings`) on the shared row. A first planner save also stores the project settings' defaults, so project settings then read "Company setting" with the default values.
  - Holidays are not deducted (they differ by branch); rows are sorted by name; the totals and flags use the rounded total.
  - "Request a person", "Open demand" and rates are not built (spec overrides).
- **Codex review (read-only):**
  - **High:** an assignment was weighted over days before joining or after leaving. Fixed test-first (`89_resource_planner.sql` failed: 100.00 for both, expected 54.55 and 45.45): the covered days are clipped to the employment dates.
  - **Medium:** a position that had ended could supply the designation, branch and department. Fixed in the same test (expected none, got "Engineer"): the position must still be in force.
  - No Critical or Low.
- **Not built:** KL-87 (updated).

## IMP-141 as built: the resource planner screen (2026-12-16)

Built to the IMP-140 and IMP-141 spec on `GET /resource-planner` and the assignment API, test-first: `planner-logic.test.ts` and `planner.test.tsx` failed first because their modules did not exist, and `navigation.test.ts` failed on the missing "Resource planner" item and `/team/resources` route.

- **`/team/resources`** (`app/(app)/team/resources/page.tsx`, `features/projects/planner.tsx`, `planner-logic.ts`), "Team › Resource planner" in the menu for `projects.assignments.view` with `projects.master.view` (icon `SlidersVertical`, since `SlidersHorizontal` is taken and each item has its own icon). `?month=2026-12` opens a month; a month more than 12 away opens the current one (Codex). A holder the API refuses (403: team scope only) sees "You don't have access to the resource planner".
  - **Header** as the design: title, subtitle, Previous and Next month (12 either way, disabled at the edges) and the KPI strip labelled "Figures for December 2026": planned utilisation against the target (warning below it), over-allocated (error sub-line when any), on the bench, and people ("On your projects" or "Active in the month").
  - **Allocation card**: "Allocation · {month}", a legend built from the projects present (then "Other projects" and "Unallocated"), and `role="table"` "Allocation by person" with real column headers (Person, Allocation, Total, Action). Each row: avatar, name, designation with "Joins 7 Dec" or "Leaves 19 Dec", the bar (segments scaled to max(100, total), `role="img"` labelled with every share and the total in words), the total in text ("120% · Over-allocated", "30% · Bench") and "Adjust {name}" (`projects.assignments.manage`) or "View {name}". The thresholds' source and how the month is weighted sit under the table. Below 720px a row stacks: person, then the full-width bar, then total and action.
  - **Drawer** (520px): the person's assignments in the month on the caller's projects (project, client, percent, range, billing) with "Change allocation" (1 to 100, If-Match) and "End assignment" (last day, not before the start), a read-only "Other projects" share, and "Add to project" (project, allocation, from, until, billing defaulting from the project; `Idempotency-Key`). A 412 and a 409 overlap each get a sentence; a success closes the drawer, announces itself (`role="status"`) and reloads the month. HR's drawer is read only.
  - Loading, empty month and error with Try again.
- **Deviations (IMP-074):**
  - The month can be changed (the design shows a fixed month; the PRD says per month), and the card head names the month shown.
  - Column headers are drawn (the design has none) and totals carry the flag in words, not colour alone.
  - "Request a person", "Open demand" and the support-view banner are not built; the KPI "People" replaces "Open demand".
  - Project colours follow the design's order (c1, c2, c3, c5, then c4, c6); other managers' projects are one grey "Other projects" share.
  - HR gets "View" and a read-only drawer.
- **Codex review (read-only):** two Medium, both fixed RED first in `planner.test.tsx`: a `?month=` beyond the API's range stranded the page on a 422 error (now the current month opens; the test failed with `?month=2028-06`), and a failed project list for "Add to project" looked like an empty one (now "The projects could not be loaded." with Try again, and Add is disabled until they load). No Critical, High or Low. A drawer bug found while checking the screenshots (a colleague's assignment on the same project was listed) was fixed RED first too.
- **Not built:** KL-87 (updated).
## IMP-140 and IMP-141: Resource planner (PRJ-006), spec (2026-12-16)

**Sources.**
- Design: `Resources.dc.html` (`DESIGN_SPEC_RESOURCES.md`). The header is at L1032-1044, the allocation card at L1045-1057, the row grid at L845-848, the KPIs at L1970-1972 and the "Adjust" drawer at L1977-1979.
- PRD: PRJ-006 (Could, post-MVP, L269). BR-SCOPE-001 approves it post-MVP, "limited to assignment and timesheet data" (decisions L46, L104).
- Permission matrix L94: project_manager "V E p", hr "V a", nobody else.
- API: `openapi/src/paths/projects.yaml`: `createAssignment` at L406 and `updateAssignment` at L459. Table `project_assignments` is in 00006 L63-111.

**Overrides (IMP-074).**
- **Permissions win over the design.** The design's single shared "manager" persona and its superadmin view are dropped. people_manager gets nothing here, and platform users get nothing (BR-PLAT-002).
- **No staffing demand.** "Request a person" and the "Open demand" KPI are not built: no PRD row exists and the scope guard rules them out (base notes L3).
- **Rates never appear** (PRJ-007).
- **Accessibility (candidate rules win):**
  - real column headers;
  - the total carries text ("120% · Over-allocated"), not colour alone;
  - the bar's label includes the total;
  - "Adjust {name}".

**IMP-140: API.**
1. **No new allocation table.** Allocations stay `project_assignments` rows. Thresholds go in a company project settings store:
   - target 85%, over-allocated above 100%, bench below 50%;
   - each value versioned, with the source "Provisional default (design Resources.dc.html, illustrative)";
   - if IMP-131 lands first, extend its utilisation-band settings rather than adding a second store.

   Edited by all-branch `projects.master.manage` holders, with If-Match, audited `project.planner_settings_updated`.
2. **`GET /resource-planner?month=YYYY-MM`.** Defaults to the current month in the company's time zone; at most 12 months either way.
   - **Permission:** `projects.assignments.view` with scopes [project, all]. A team-only holder gets 403. This is a recorded default: no new permission code.
   - **Project scope (PM):** rows are the people with an assignment overlapping the month on a project the caller manages (`app.bound_user_covers_project`).
     - Their allocation on other projects is returned as one unnamed segment, "Other projects n%". The total and the over-allocation flag are therefore right without exposing other managers' assignments.
     - This needs a definer aggregate function, because the API narrows reads today (00022).
   - **All scope (HR):** every employee active in the month, every project named. Filters: branch and department.
3. **Utilisation is allocation-based (planned), not timesheets.** The KPI is labelled "Planned utilisation", to tell it apart from IMP-131's timesheet utilisation.
   - **Monthly weight.** Each assignment's percent × (company working days it covers in the month ÷ the month's working days). Working days leave out `leave_settings.weekly_off_days`. Holidays are ignored, because they differ by branch.
   - **Weighting is mechanics, not an HR rule.** It is recorded as a default.
   - **People.** A person joining or leaving mid-month shows the date on their sub-line ("Joins 7 Dec"). People not active in the month are left out.
4. **Response:**
   - KPIs: planned utilisation (the mean of min(100, total)), over-allocated count, bench count, people;
   - rows: employee, designation, joining and exit dates, segments (project ID or null, name, client, weighted percent, billable), total, flags;
   - the thresholds with their source.

   Flags are computed on the server.
5. **Editing uses the existing assignment API only. There is no per-month edit.**
   - Change allocation: `updateAssignment`, for the assignment's whole range.
   - End assignment: `updateAssignment` with `endDate`.
   - Add to project: `createAssignment`, with billable defaulting from the project and editable, and `Idempotency-Key`.
   - A change from a date is two explicit steps, end then add. There is no hidden split.
   - Allocation stays 0 < x ≤ 100 per assignment (00006 L98). A total over 100 is allowed and flagged.
6. **Demo data.** The seed's projects gain one person at 120% and one under 50%. All of it is fictional.
7. **Tests, RED first (Go integration):**
   - a PM sees only people on their projects, and never another company's;
   - other projects come back as one unnamed segment;
   - month weighting at the edges (an assignment starting mid-month, weekly offs);
   - the flags against the settings;
   - a team-only holder and an employee get 403;
   - HR's all-scope rows;
   - settings If-Match and audit.

   Plus a DB test for the definer function's scope and grants.

**IMP-141: screens.**
1. **Route and navigation.** `/team/resources`, under Team › Resource planner (`sliders` icon), shown to holders of project or all scope. It follows the composition at L1030-1057: the header with KPIs, then the allocation card with a legend built from the projects actually present.
2. **Month picker.** A previous/next month picker is added, because the PRD says "per month" while the design shows a fixed month (IMP-074).
3. **Row action.** "Adjust {name}" (PM only) opens a 520px drawer with:
   - the person's assignments in the month: editable rows for the caller's projects and a read-only "Other projects" row;
   - "End assignment";
   - "Add to project" (project, allocation 1-100, from, until, billable).

   HR sees "View" and gets a read-only drawer. A 409 overlap and a 412 stale version each get a sentence.
4. **Responsive.** Below 720px a row becomes a stacked card, with the bar full width and the total and action on one line. This fixes the design's clipping (spec L83).
5. **Tests:**
   - Vitest RED first;
   - mock e2e with axe in light and dark, at desktop, tablet and mobile sizes;
   - a real-API journey: the seed PM sees the over-allocated person, ends one assignment, and the total and flag update; an HR user's view is read-only.

**Depends on:** IMP-133 (`GET /assignments` and the extended project fields) and, if built, IMP-131's settings store. One migration: the settings and the definer aggregate.
**Size:** M.

---

## IMP-142 as built: profile change requests, API and database (2026-12-16)

Built to the IMP-142 and IMP-143 spec, test-first. `ACUBE_MIGRATE_TO=65 bash db/scripts/test.sh` failed only `90_profile_changes.sql`, with 42883 (`app_update_own_contact` did not exist). `TestMyContact` failed on the old profile (no contact, no field lists), and `TestChangeRequests` and `TestChangeRequestRouting` failed with 404 before the handlers were served.

- **Migration `00066_profile_changes.sql`:**
  - **`employees`** gains personal email, current address, city and PIN, permanent address, city and PIN, and emergency contact name, relation and phone (Personal; checked formats). `app.write_employee_contact` (invoker, no EXECUTE for anyone) writes only an allowed list of them. `app.app_update_own_contact(version, fields)` (definer, `acube_app` only) lets the bound user edit their own self-edit list (preferred name, mobile and the current address and emergency contact), checks the version (ACB06) and audits `employee.contact_updated` with the field names only. That name is written by the database, so it is reserved. `app.app_set_employee_contact(employee, version, fields)` (definer) lets an `employees.records.manage` holder covering the employee's branch set every contact field but preferred name and mobile, audited `employee.updated` with the field names.
  - **`employee_bank_accounts`** gains bank name, branch name and account type (savings, current, salary), null for older accounts.
  - **`employee_change_requests`** (Sensitive; RLS; never deleted): type `bank_account` or `pan`, the proposed account (holder, number sealed and bound to the `account_id` the approved account will take, last 4, IFSC, bank, branch, type, make primary) or PAN (sealed and bound to the employee, last 5), an optional note and proof document, the approval request, the status, the decision and its reason. One pending request per type and employee (partial unique index). The guard trigger lets only the employee file their own request, pending and undecided, and stamps them as the requester. Afterwards only the status, the reason and the approval link change. Only the requester cancels. Only a holder of `employees.bank.manage` covering the employee, who is not the requester and not the employee, decides; the guard stamps who and when. A rejection needs a reason. The verify trigger checks that the proof is the employee's own `bank_proof` or `pan_card` document, not rejected.
  - Notification types 40-42: `profile.change_requested` (to the approver, Approvals), `profile.change_approved` and `profile.change_rejected` (to the requester, `/me/profile`); the titles carry no bank or identity data. Nine audit actions for the API (bank and PAN change requested, approved, rejected and cancelled, and `employee.change_request_revealed`). Catalogue fingerprint `387 2b2cdffbce9cce118c15e900c48216f3`.
- **`GET /me/profile`** now answers the contact details and three server-side lists: `editable`, `hrOwned` ("Ask HR to change": legal name, birth date, gender, joining date, employee ID, work email, position, permanent address) and `changeRequest` (bank account, PAN), with the employee record's version as the ETag.
- **`PATCH /me/profile/contact`** (If-Match: 428 without, 412 when stale) saves the self-edit fields at once; any other property, an Aadhaar number included, is 422 at its pointer.
- **`POST /me/change-requests`** (Idempotency-Key): a bank account or a PAN, never both (422 `/bankAccount` or `/pan`), an individual's PAN, the caller's own proof (422 `/proofDocumentId`), one pending per type (409 `already_pending`). The approver is the first active holder, by user ID, of both `employees.bank.manage` and `approvals.decide` covering the employee's branch, never the requester (409 `no_approver` when nobody can). It files an `employee.bank_change` or `employee.pan_change` approval request with one step, notifies the approver and audits `…_requested`. **`GET /me/change-requests`** lists the caller's own, masked. **`POST /me/change-requests/{id}/cancel`** withdraws a pending one and its approval request (409 `not_pending` otherwise).
- **`GET /change-requests?status=`** and **`GET /change-requests/{id}`** (`employees.bank.view` or `.manage`; the database narrows to covered employees) answer masked requests, the latter with what is on file now (the primary account and the masked PAN). **`POST /change-requests/{id}/reveal`** (`employees.bank.manage`, covering, pending only, a reason of 3 to 200 characters) answers the full number or PAN and audits the reason.
- **Decision:** `decideApprovalStep` locks the change request first (the order cancelling uses) and, in the same transaction, applies it. An approved account is inserted with the request's ciphertext as it is, under the `account_id` it was sealed for, verified now, and primary when asked or when it is the employee's first; other accounts are never deleted. An approved PAN replaces the one on file through `employee_tax_ids`. Then the requester is notified and the decision audited. Payroll is told by IMP-101's input marks (the PAN, and who has a primary account), so a computed run needs computing again. An exported bank advice never changes.
- **HR:** `GET /employees/{id}` answers `contact`, and `PATCH /employees/{id}` takes the contact fields (unchanged values keep the record's version). Bank account answers carry bank name, branch and type.
- **Seed:** `SeedDemo` grants Priya Venkatesh `employees.bank.view` and `employees.bank.manage` (she already decides approvals).
- **Deviations and defaults (IMP-074):** the approver also needs `approvals.decide`, because the inbox decision requires it. The approver is fixed when the request is filed. Proof is optional. Passport, visas, family, nominees and skills are not built (KL-117).
- **Codex review (read-only):** one Medium: `hrOwned` (and the `ProfileField` enum) left out permanent city and PIN, department, designation, branch, reporting manager and status, so a screen could not lock them from the server's list. Fixed RED first (`TestMyContact` failed: `hrOwned lacks permanentCity`). No Critical, High or Low.
- **Not built:** KL-117 (new).

## IMP-143 as built: profile change screens (2026-12-16)

Built to the IMP-142 and IMP-143 spec on the IMP-142 API, test-first. Vitest RED first: `profile-changes-logic.test.ts` failed to import, and 12 tests failed in `profile-changes.test.tsx`, `employees.test.tsx` and `overview.test.tsx` (no contact card, no "Held by HR", no change requests, no inbox tabs, no review sheet, no card).

- **`/me/profile` (Overview).** A "Contact details" card shows the preferred name, mobile, personal email, current address and emergency contact. "Edit" (named "Edit contact details") opens a modal that offers only the server's `editable` list, checks phone, email and PIN as the API does, sends only what changed (a cleared field as null) with the profile's version (If-Match), and explains a stale version. It saves at once: "Contact details saved and recorded in the audit log." A "Held by HR" card has a lock note and shows the server's `hrOwned` values that the profile carries (employee ID, work email, position, reporting manager, permanent address), and names the rest. "Ask HR to change" files a help desk ticket (HR queue) that names the chosen field and nothing else.
- **`/me/profile/bank` (Bank & IDs).**
  - "Change bank account" opens the 520px drawer: bank name, branch, account number with confirmation, IFSC (the design's check), name as per bank, account type (Savings, Current, Salary), "Make this my primary account for salary", and an optional proof chosen from the person's own documents of type bank proof. The button is "Submit for approval".
  - A pending request shows a "Waiting for approval" banner, masked, with "Cancel request"; the button for that kind is disabled while one is pending.
  - A PAN card with "Request a correction": the PAN, checked as an individual's, and an optional PAN card proof.
  - A "Requests" table lists every request, masked, with its status and any rejection reason.
  - Messages never promise a payroll month. 409 `already_pending` and `no_approver` are explained.
- **Approvals inbox.** Two tabs, "Bank changes" and "PAN corrections", list the requests masked. Each has "Review" only: a change is never decided unseen. The 520px review sheet shows "On file now" and "Requested", masked. It also has:
  - the attached proof, opened through the audited download link when the approver may read the employee's documents;
  - "Reveal the full number" (or PAN) with a reason of at least 3 characters (the API audits it);
  - Approve, and Reject, which opens the inbox's reason dialog.

  A request whose details fail to load has "Try loading it again".
- **HR.** The employee record's Overview shows "Contact details", and "Edit details" sets the contact fields HR owns: personal email, current and permanent address with city and PIN, and the emergency contact. They are checked as the API checks them. The people overview (`/hr`) has a "Bank detail changes" card with the count of pending requests in the viewer's branches (`employees.bank.view` or `.manage`), linking to Approvals. The inbox card names the new types, and resignations, which it showed as a code.
- **Seed:** `SeedBrowser` adds Uma U (`uma@…`, ATS-000910 and TBX-000910), an employee with no bank account, for the real-API journey. Her approver is the journeys' administrator, the only holder of both codes. The demo directory count is now 34.
- **Deviations and defaults (IMP-074):**
  - The design's contact drawer "Send to HR" saves at once (matrix "V E o"; spec).
  - No "Payment mode"; a confirm-number field.
  - The proof is chosen from Documents (upload there first); nothing here uploads.
  - "Request a change" buttons in the profile header are not added; the cards' own buttons are the entries.
  - The design draws no approval view; the sheet follows the spec.
- **Codex review (read-only):** two High and two Medium, all fixed test-first (the new and changed tests failed first).
  - **High:** the bank and PAN forms had a free-text note shown to approvers, which could carry a full number past the masking. The forms no longer have a note. The API now refuses a note holding a PAN-shaped value or nine or more digits however spaced, with 422 `/note` `not_allowed` (`TestChangeRequests` failed with 201 first; contract description updated).
  - **High:** "Ask HR to change" had a free-text note in the ticket. The ticket now names the field only.
  - **Medium:** the review sheet did not link the proof. It now opens it through the download link, or says that documents access is needed.
  - **Medium:** a request whose details failed to load could not be retried. It now has "Try loading it again".
  - No Critical or Low.
- **Not built:** KL-117 (updated).
## IMP-142 and IMP-143: Profile change requests (HR-008), spec (2026-12-16)

**Sources.**
- Design: `Profile.dc.html` (`DESIGN_SPEC_PROFILE_CHANGES.md`): the section rules in `SECT` at L2613-2633, the contact drawer at L2704-2706, the bank drawer at L2707-2710, and the audit sample in `Audit.dc.html` at L2251-2255.
- PRD: HR-008 (Must, MVP, L193). Matrix L72: own non-HR fields "V E o". Matrix L73: bank and identity "V R C o (change request)".
- API: `addEmployeeBankAccount` (`people.yaml` L374) and `setEmployeePan` (L721), both under `employees.bank.manage`. Generic approvals: 00006 L6-41 and `decideApprovalStep`.

**BR-APR-001 is Open** (decisions L66). Its provisional default (L187: one step, never the requester, 409 `no_approver` when nobody can approve) is reused for routing.

**What can be built regardless of BR-APR-001:**
- the self-edit of non-HR fields (no approval needed);
- "Ask HR to change";
- the request store, history and screens.

Only the approver choice uses the provisional default.

**Overrides (IMP-074):**
- Contact edits save directly, because the matrix's "V E o" wins over the design's "Send to HR".
- The About "Request a change" button is gated by role. Manager, payroll and admin get nothing (matrix L74).
- No Aadhaar row or field anywhere (BR-DATA-002 open; decisions L168).
- "Payment mode" is removed from the employee's bank form: salary is paid by bank transfer, and cheque or cash is a full and final settlement matter (Profile L2623).
- A confirm-account-number field is added.

**Recorded default: field ownership (HR-008 has no BR row).**
- **Self-edit, saved at once and audited:** preferred name, mobile, personal email, current address (lines, city, PIN) and emergency contact (name, relation, phone).
- **Change request with approval:** a new bank account (optionally primary), and PAN.
- **HR-owned, shown with "Ask HR to change":**
  - legal name and birth date;
  - gender and joining date;
  - employee ID and work email;
  - position, department, designation, branch, manager and status;
  - permanent address;
  - education and previous employment, once stored.

  "Ask HR to change" opens a help desk ticket in the HR queue naming the field, with no values. This is the IMP-134 pattern.
- **Not in this unit:** passport, visas, family, nominees, skills and certifications. None has a table. The nominee 100% rule and the guardian rule are undecided, and a passport is an identity change. Each tab keeps its current read-only text.

**IMP-142: API and database.**
1. **Columns.**
   - `employees` gains personal email, current address, permanent address and emergency contact. These are Personal data, validated, readable through the existing own and branch-scope policies.
   - `employee_bank_accounts` gains bank name, branch name and account type (savings, current or salary, as a fixed CHECK).
   - `EmployeePatch` gains the new fields for HR (`employees.records.manage`, branch scope).
2. **`PATCH /me/profile/contact`** (If-Match) edits only the self-edit list; any other property is 422. Audited `employee.contact_updated`. `GET /me/profile` returns the values plus server-side `editable` and `hrOwned` field lists, so the screen never decides ownership itself.
3. **Table `employee_change_requests`.**
   - Columns: type (`bank_account` or `pan`), employee, proposed values (the account number and PAN sealed with the field cipher, D4; last 4 or 5 kept in clear), optional proof `file_id` (document type `bank_proof`, from the IMP-119 uploads), and status (pending, approved, rejected or cancelled).
   - Reason, decided by and decided at. A rejection needs a reason.
   - One pending request per type per employee, by a partial unique index.
   - Each request is registered as an `approval_requests` row of type `employee.bank_change` or `employee.pan_change`.
4. **Routing.**
   - The approver is an active holder of `employees.bank.manage` covering the employee, the first by user ID, never the requester (matrix principle 6). With nobody, the answer is 409 `no_approver`.
   - An HR user's own request therefore goes to another holder.
   - No default role holds the permission (decisions L158), so the demo seed grants it to one HR user.
5. **Approval** (`decideApprovalStep`) applies the change in the same transaction:
   - Bank: insert the account through the `addEmployeeBankAccount` database path, with `verified_at` set and, if asked, `is_primary` moved (00020 allows only that update). Old accounts are never deleted.
   - PAN: through the `setEmployeePan` path.
   - Payroll impact:
     - a computed run that is not yet approved must be computed again (the IMP-101 input-change rule);
     - a bank advice already exported is never changed (decisions L158);
     - the new primary applies from the next advice exported.
6. **Endpoints.**
   - `POST /me/change-requests` (with Idempotency-Key);
   - `GET /me/change-requests`;
   - `POST /me/change-requests/{id}/cancel`;
   - `GET /change-requests` and `GET /change-requests/{id}`, for the approver, branch scope, masked.

   Seeing the full new number uses an audited reveal with a reason (the HR-009 pattern).
7. **Notifications and audit.**
   - Notifications through `app.notify`: submitted (to the approver) and decided (to the requester). Titles carry no bank or PAN data (the IMP-135 scanner test covers them).
   - Audit: `employee.bank_change_requested`, `_approved`, `_rejected` and `_cancelled`, and the same for PAN.
8. **Tests, RED first:**
   - own-only access and tenant isolation;
   - an Aadhaar property is 422;
   - ciphertext at rest (DB test);
   - masked answers;
   - never approving one's own request, and 409 `no_approver`;
   - one pending per type, cancel, and a rejection's reason;
   - atomic apply with the primary moved;
   - notification recipients and titles;
   - a stale If-Match on contact.

**IMP-143: screens.**
1. **`/me/profile` › Personal.** Contact "Edit" opens the 480px modal: mobile, personal email, current address and city, and emergency contact. It saves "Saved and recorded in the audit log". HR-owned sections show a lock note and "Ask HR to change".
2. **Bank & IDs.**
   - "Change bank account" opens a 520px drawer: bank name, branch, account number with confirmation, IFSC (with the design's check at L2709), name as per bank, account type, "Make this my primary account", and an optional proof upload. The button is "Submit for approval".
   - A pending banner on the section, with "Cancel request".
   - A "Requests" history list.
   - PAN: "Request a correction".
   - Toasts never promise a payroll month.
3. **Approvals and HR.**
   - The approvals inbox gains both types, with a detail sheet: masked old → new, the proof link, "Reveal" with a reason, and Approve or Reject (reason required).
   - The HR employee record edits the new contact fields.
   - The HR dashboard's "Bank detail changes" tile shows the real count.
4. **Tests:**
   - Vitest RED first;
   - mock e2e with axe;
   - a real-API journey: an employee submits a bank change; the approver (the seeded HR holder) approves it in the inbox; the employee sees the new primary, masked, and a notification.

**Depends on:** IMP-119 and IMP-120 (uploads, built), IMP-135 (notify, built), the approvals inbox (IMP-066) and IMP-117 (help desk, for "Ask HR to change"). One migration: the columns, the request table, the notification types and the audit actions.
**Size:** L.

---

## IMP-144 as built: master data and grades, API and database (2026-12-16)

Built to the IMP-144 and IMP-145 spec, test-first. `ACUBE_MIGRATE_TO=66 bash db/scripts/test.sh` failed only `91_master_data.sql` ("relation app.master_lists does not exist"). With the handlers removed, `TestMasterValues`, `TestMasterDataPermissions` and `TestGrades` failed with 404 on `/master-lists`, `/master-lists/countries/values` and `/grades`.

- **Migration `00067_master_data.sql`:**
  - **`app.master_lists`** (platform catalogue, read-only to `acube_app`): nine lists in the design's order and groups (People & HR, Payroll & banking, Travel & immigration, Help desk). Four are editable (family relations, banks, visa types, countries), each with the design's sample values as suggestions. Five are fixed, each carrying the database's own value set and a note naming why: employee statuses (00005), separation types (00055), document types (00056), bank account types (00066) and help desk categories (00053). Payment modes are not listed (nothing consumes them).
  - **`master_values`** (company, list, stable ID, label 1-80 trimmed, active, sort order, created and updated by and when): RLS; labels unique per list ignoring case, hidden values included (unique index on `lower(label)`); restrictive insert and update policies need all-branch `organization.structure.manage` (`app.bound_user_all_scope`); column grants only, no DELETE grant, and delete and truncate triggers refuse. The guard trigger refuses a value in a fixed list (23514), stamps who and when, and refuses a move to another list or a change of the stamps (42501).
  - **`master_value_labels`**: each label a value has had, with `valid_from`, `valid_to` and who changed it, written only by the definer trigger on insert and on a label change (select-only to `acube_app`; never deleted). One current label per value.
  - **`grades`** (company, code `^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$` unique ignoring case, name 1-100, level 0-99, active or inactive): the same policies, grants and no-delete triggers. No CTC band column: BR-PAY-002 is open and proposes no default.
  - **`designations.grade_id`** (optional; foreign key on the company and grade, so another company's grade is refused with 23503). The guard lets only an all-branch structure manager change it (42501) and refuses linking an inactive grade (23514); an inactive grade stays where it is.
  - **`app.grade_headcounts()`** (definer, `organization.structure.view`): people per grade, counted as the headcount report counts (L1292): employees not exited whose current position's designation is in the grade. **`app.helpdesk_queue_handlers()`** (definer, `organization.structure.view`): the active users holding each `helpdesk.{q}.handle`, with whether any of their assignments covers all branches.
  - Seven audit actions: `organization.list_value_added`, `_renamed`, `_hidden`, `_shown`, `organization.list_values_suggested_added`, `grade.created`, `grade.updated`. Catalogue fingerprint `392 aa797e1230a1db36c08e56ff9b539e11`.
- **Endpoints** (reads `organization.structure.view`; writes all-branch `organization.structure.manage`, else 403):
  - `GET /master-lists`: the lists with value and hidden counts, and the read-only help desk routing (four queues and their handlers).
  - `GET /master-lists/{listKey}/values?status=`: a fixed list answers its codes and labels; an editable list answers its values, and its suggestions with their source and how many are missing. An unknown list is 404.
  - `POST /master-lists/{listKey}/values` (Idempotency-Key): 422 `/label` `duplicate` or `invalid`; 422 `fixed_list` for a fixed list. `POST /master-lists/{listKey}/suggested` adds the missing suggestions under an advisory lock and audits the count added.
  - `GET /master-values/{valueId}` (with its label history) and `PATCH /master-values/{valueId}` (label or active, If-Match: 428 without, 412 stale), audited as renamed (before and after), hidden or shown.
  - `GET /grades` (each with its designations and people, and `ctcBand: {status: not_set, note: "Not set · waits for BR-PAY-002"}`), `POST /grades` (Idempotency-Key; 422 `/code` `duplicate`) and `PATCH /grades/{gradeId}` (If-Match).
  - `Designation` gains `gradeId`; `PATCH /designations/{id}` takes it (422 `/gradeId` `not_found` or `inactive`; 403 for a branch-limited manager, checked before the version).
- **Seed:** `SeedDemo` adds the design's G1-G8 codes and names (no bands) and links seven designations, so the grades show people.
- **Deviations and defaults (IMP-074):**
  - "Used by" is null ("Not used yet") for every value: no record references a value ID yet. The bank name on an account is free text (IMP-142), and counting by label would be wrong after a rename.
  - The design's "Add suggested values" is an endpoint of its own, `POST /master-lists/{listKey}/suggested`.
  - No consumer exists yet, so "hidden values are refused for new records" is enforced by the store only (hidden values are listed with `status=active` filtered out); consumers will check it when they reference value IDs (KL-118).
  - Fixed values have no ID, so they cannot be renamed or hidden: the only write paths for a fixed list (add, suggested) answer 422 `fixed_list`.
  - One grade per designation; only all-branch managers link grades.
  - **Test-expectation corrections:** an unknown list key is 404 (a resource), not 400; DELETE on a value or a grade is 404 (no such operation in the contract), not 405. Neither weakens a check: both still prove the operation is refused.
- **Codex review (read-only):** no Critical or High; two Medium, one Low and three coverage notes, each assessed.
  - **Medium, not valid:** "`app.helpdesk_queue_handlers()` does not require an active assignment." A role assignment has no validity window: revoking deletes its `user_roles` row, and the function joins assignments as `app.current_user_has_permission` does. A test now proves a revoked assignment drops out, and adds tenant B and the all-branch flag.
  - **Medium, kept and recorded:** "people per grade counts on-notice employees." The count follows the headcount report (L1292: people who have not left), so a person serving notice still counts; recorded as a default in the decisions file. A test now proves on notice counts and exited does not, and that tenant B counts only its own grades.
  - **Low, fixed:** a clock stepped back could close a label before it began (and fail the history check). The trigger now closes it no earlier than the current label's start; a test moves the current label into the future and renames.
  - **Coverage notes:** a consumer-level hidden-value test waits for a consumer (KL-118); fixed values have no ID, so there is nothing to rename or hide (above).
- **Not built:** KL-118 (new); KL-72 updated.
## IMP-145 as built: master data and grades screens (2026-12-16)

Built to the IMP-144 and IMP-145 spec on the IMP-144 API, test-first. Vitest RED first: `masterdata-logic.test.ts` and `masterdata.test.tsx` failed to import, and six tests failed in `structure.test.tsx` (no `GradesPanel`, no "Grade" column).

- **`/organisation/structure`.** The tabs are Org chart, Branches, Departments, "Designations & grades" (id `designations`) and "Master data" (id `lists`).
- **Master data.** A side list ("Master data", "Values used in forms") with the lists by group, each with its counts ("6 values · 1 hidden", "No values yet", "4 values · set by the system"), collapsible groups and a search; "Help desk routing" joins Help desk. The card for the chosen list:
  - an editable list: active and hidden pills, a "New value" field with "Add value" (checked as the API checks: present, at most 80 characters, not already in the list ignoring case, hidden values included), the suggestions with their source and "Add N suggested values", and a values table (value, "Used by", an Active/Hidden switch, "Rename"). The rename modal says records keep the value and show the new name; a stale version fetches the latest and says what it is now. The foot note: "Values are never deleted; hide a value to stop new use." Each change is announced in a status line.
  - a fixed list: its values and codes, read-only, under a lock note naming why.
  - the routing: each queue and its handlers ("(some branches)" for a branch-limited one), "No one handles this queue yet", and "Manage in Roles" (`/admin/users`). Nothing is edited here.
  - Below 720px the side list stacks above the card and each value row stacks, its switch and Rename on a second line.
- **Designations & grades.** Designations gain a "Grade" column and, when editing, a "Grade" select offering active grades (and the designation's own, marked inactive); the grade is sent only when it changes, so a branch-limited manager can still rename. "Grades" below lists each grade by level: grade, level, designations, "CTC band" ("Not set · waits for BR-PAY-002"), people and status, with "Add grade" and "Edit G…" (code, band name, level 0-99 checked before sending, and status when editing; a taken code is refused on its field). The two panels refresh each other on save.
- **Seed:** `SeedBrowser` adds Lata Lists (`lists@…`, all-branch structure manager) and Pari Payroll (`pari@…`, payroll and structure reader) for the journey.
- **Deviations and defaults (IMP-074):**
  - No delete, drag grip or "Default" tag (spec overrides).
  - The grades sit under the designations on one tab rather than in a sub-tab; the grade editor is the kit modal, not the design's drawer, and has no CTC fields.
  - "Used by" reads "Not used yet" for every value (IMP-144 as built).
  - The manage controls show for any `organization.structure.manage` holder; a branch-limited one is refused by the API when saving (KL-118).
- **Codex review (read-only):** one High, fixed test-first: after a stale rename the dialog asked to save again but kept the old version, so the second save failed too. It now fetches the value (`GET /master-values/{id}`), keeps its version and names its current label (`masterdata.test.tsx` failed first: the second save sent `"1"`, not `"8"`). No Critical, Medium or Low.
- **Found by the real-API journey, fixed test-first:** a grade added on the page was not offered to designations until a reload, and a grade did not show a designation linked to it. `DesignationsAndGrades` now refreshes each panel when the other saves (`structure.test.tsx` failed first).
- **Not built:** KL-118.
## IMP-144 and IMP-145: Master data and grades (ORG-005, ORG-006), spec (2026-12-16)

**Sources.**
- Design: `Organisation.dc.html` (`DESIGN_SPEC_MASTER_DATA.md`):
  - the master data tab: L1402-1520, data at L2437-2467;
  - the grades tab: L2525-2531, drawer at L2547-2548.
- PRD: ORG-005 (L162; the grades G0-G6 are examples) and ORG-006 (L163; values hidden, never deleted).
- Built already: IMP-059 departments and designations, with DELETE revoked (00017). KL-72 records that the lists are not in the contract. Matrix L79: hr "V C E a"; payroll, it_admin and org_admin "V"; employee "V (directory data)".

**Overrides (IMP-074):**
- No "Delete" button: PRD ORG-006 and IMP-059 win over the design's delete of unused values.
- it_admin and platform users do not edit (the matrix wins over the design's admin and superadmin edit).
- "Existing records update too" becomes a rename with history.
- The drag grip and the "Default" tag are not built: they have no behaviour.

**IMP-144: API and database.**
1. **Editable lists (new store).**
   - Tables `master_lists` (fixed keys) and `master_values` (company, list key, stable ID, label, active, sort, created and updated by).
   - The editable lists are Banks, Visa types, Countries and Family relations.
   - Labels are unique per list, ignoring case, hidden values included; this is checked on add and on rename. At most 80 characters.
   - No DELETE grant. "Hide" sets the value inactive: it stays on existing records and is refused for new ones by the consumers' checks.
2. **Renames keep history.**
   - Records reference the value ID, never the label.
   - `master_value_labels` (value, label, valid_from, valid_to, changed_by) is written by a trigger on rename.
   - Screens show the current label. A closed record (an exit, a report) can show the label as at its date.
   - Audit: `organization.list_value_added`, `_renamed` (before and after) and `_hidden`/`_shown`.
3. **Lists that clash with fixed database value sets stay fixed.** They are read-only, with the note "Set by the system", and have no add, rename or hide:
   - Employee statuses: probation, active, on_notice, exited (00005 L20). The design's seven mix worker type with lifecycle.
   - Separation types: the seven in 00055 L147.
   - Document categories, shown as the ten document types of 00056 L53-54.
   - Help desk categories: it, hr, payroll, facilities (00053 L178).
   - Bank account types: savings, current, salary (the IMP-142 CHECK).
   - Payment modes: not shown, because nothing consumes them. Salary is paid by bank transfer, and a cash or cheque settlement is undecided.

   Turning a fixed set into labels over codes would need its CHECK and branching code migrated. That is a follow-up, not this unit.
4. **New companies.** A new company starts with empty editable lists and "Add suggested values": the design's samples, labelled as suggestions, as with IMP-111's claim types. "Used by" is a count only where a consumer exists (Banks, once IMP-142's bank name takes suggestions); otherwise "Not used yet".
5. **Help desk routing** is read-only. Each of the four fixed queues shows its handlers: the active holders of `helpdesk.{q}.handle` by name, with "Manage in Roles". Team emails and round-robin are not built: BR-HELP-001 does not cover them and no email provider exists (KL-28).
6. **Grades (ORG-005).**
   - Table `grades`: company, code (unique, ignoring case), name, level (an integer used for order), active. No DELETE.
   - `designations.grade_id`: optional, one grade per designation (a recorded default).
   - People per grade: active employees whose current position's designation is in the grade.
   - **The CTC band is not built.** BR-PAY-002 is Open and the decisions file proposes no default (decisions L56), so the column reads "Not set · waits for BR-PAY-002". Nothing blocks or warns on a salary.
   - A new company starts with no grades. The demo seed adds the design's G1-G8 codes and names as labelled samples, without bands.
7. **Endpoints.**
   - `GET /master-lists`;
   - `GET /master-lists/{key}/values`;
   - `POST /master-lists/{key}/values` (with Idempotency-Key);
   - `PATCH /master-values/{id}` (label or active, If-Match);
   - `GET /grades`, `POST /grades` and `PATCH /grades/{id}`;
   - `PATCH /designations/{id}` gains `gradeId`.

   Reads need `organization.structure.view`; writes need all-scope `organization.structure.manage`.
8. **Tests, RED first:**
   - tenant isolation;
   - no DELETE privilege (DB test);
   - a duplicate label on add or rename gives 422;
   - a hidden value is refused for new use but kept on existing records;
   - the label history row;
   - the fixed lists are read-only (405 or 422);
   - grade code uniqueness, and a designation-grade link to another company's grade is refused;
   - permissions per role.

**IMP-145: screens.**
1. **`/organisation/structure` gains the "Designations & grades" and "Master data" tabs**, following L1017-1019 and L1402-1520.
2. **Master data tab:**
   - the side list (groups, search, collapse) and the list card (pills, add row, values table with the "Active"/"Hidden" switch and "Rename" modal);
   - the foot note reworded to "Values are never deleted; hide a value to stop new use.";
   - the fixed lists' cards have no controls and carry a note naming why;
   - the routing table is read-only.
3. **Grades tab:**
   - the kit table: grade, designations, "CTC band" ("Not set"), people, Edit;
   - the "Grade" modal with code, name and level (the CTC fields are left out);
   - the designation drawer gains "Grade".
4. **Responsive.** Below 720px a value row stacks: the switch and actions on a second line. This is a fix, because the design has no breakpoint.
5. **Tests:** Vitest RED first, mock e2e with axe, and a real-API journey: HR adds, renames and hides a bank, then creates a grade and links a designation; a payroll user sees read-only.

**Depends on:** IMP-059 (built) and IMP-117 (help desk, built). IMP-142 for the bank account type set and the Banks consumer: build IMP-142 first, or keep account types out until it lands. One migration.
**Size:** M.

---

## IMP-146 as built: shifts and attendance policy, API and database (2026-12-16)

Built to the IMP-146 and IMP-147 spec on the BR-ATT-001 provisional defaults (decisions L196). Database first, test-first: `ACUBE_MIGRATE_TO=67 bash db/scripts/test.sh` failed only `92_shifts.sql` ("relation app.attendance_state_rules does not exist"). The Go handlers were written before their integration tests (not RED-first); the tests then found three faults, recorded below.

- **Migration `00068_shifts.sql`:**
  - **`app.attendance_state_rules`** (platform, read-only to `acube_app`). Each row names its source: "Provisional default (BR-ATT-001)", research 2026-12-15 items 3 and 17.

    | State | Daily cap | Women's night window |
    |---|---|---|
    | IN-TN | 8 h | 20:00-06:00 |
    | IN-KA | 9 h | 19:00-06:00 |
    | IN-MH | 10 h | 21:30-07:00 |
    | IN-TG | 10 h | 20:30-06:00 |
    | `*` "State not set" | 8 h | 19:00-07:00 |

    The `*` values are the strictest of the four and the company night window of the spec.
  - **`shifts`:**
    - columns: name 1-60, unique ignoring case; fixed or flexi; start; end (an end at or before the start crosses midnight); break 0-240; ISO weekdays; for flexi, core start, core end and net minutes (CHECK); active; source;
    - never deleted;
    - writes need all-branch `attendance.manage` (restrictive policies, column grants);
    - every company, and each new one (trigger `tenants_attendance_defaults`), gets "General" 09:00-18:00, a 60-minute break, Monday to Friday, source "Provisional default (BR-ATT-001)".
  - **`attendance_settings`** (one row per company):
    - grace minutes, default 15 (0-120);
    - the night safeguards checklist: eight keys from research item 18 (transport, gps, verified_drivers, guards, cctv, lighting, emergency_numbers, icc), with who confirmed it and when. The confirmer must be the bound user.
  - **`night_consents`:**
    - an employee's written consent from a date, revocable on a date; one open consent per employee; never deleted;
    - writes need `attendance.manage` covering the employee; the recorder and revoker are stamped by trigger;
    - a revoked consent stays revoked.
  - **`branches.state_code`** is generated from the state text: Tamil Nadu, Karnataka, Maharashtra and Telangana map to IN-TN, IN-KA, IN-MH and IN-TG; any other state gives null, which uses `*`. **`branches.default_shift_id`** is set only through `app.app_set_branch_shift` or by an all-branch manager (guard trigger); an inactive shift is not set anew.
  - **`employee_shift_assignments`:**
    - employee, shift, effective_from, effective_to (exclusive);
    - EXCLUDE on overlapping ranges; only the end changes later; never deleted;
    - `attendance.manage` covering the employee.
    - The definer guard refuses an inactive shift (23514). For an employee recorded as female, it refuses a shift crossing her branch state's night window (`app.shift_crosses_window`, a 48-hour clock) unless all eight safeguards are confirmed and an unrevoked consent was given on or before the start (SQLSTATE `ACB10`). Gender is read by the guard only.
  - **Readers** (definer, `acube_app` only):
    - `app.employee_shift_days(employee, from, to)`: each day's shift, from the assignment, else the branch default, with the state cap; at most 63 days; for the employee, their manager or covering attendance readers;
    - `app.employee_night_rule(employee, on)`: the night window, no gender;
    - `app.attendance_day(employee, at)`: the bound company only.
  - **Night attribution** (spec item 5, research item 23). `app.attendance_day_of` (owner only) gives an instant's attendance day: the company date, or the day before when the previous day's shift crosses midnight and the instant is before its cutoff (the middle of the gap between that shift's end and its next start; 11:00 for 18:30-03:30). `app.stamp_attendance_punch` (00025) now stamps `work_date` with it and becomes a definer trigger. A night shift's punches therefore stay on its start date, and check-in and check-out alternate across midnight.
  - Eight audit actions: `shift.created`, `shift.updated`, `shift.assigned`, `branch.default_shift_set`, `attendance.settings_updated`, `attendance.night_safeguards_confirmed`, `attendance.night_consent_recorded`, `attendance.night_consent_revoked`.
  - Catalogue fingerprint `403 920612cb4daff543c507671f4911bb75`.
- **Endpoints:**
  - **Shifts.** `GET /shifts` (the shifts with the branches whose default each is, and the state rules); `POST /shifts` (Idempotency-Key); `PATCH /shifts/{shiftId}` (If-Match). Refusals:
    - a span over 12 h gives 422 `/endTime` `spread_over`, naming its source;
    - a flexi shift needs its core and net hours;
    - when the shift is already in use, net hours above the strictest daily cap among its branches and assigned people give 422 `/startTime` `daily_cap`, naming the state and source;
    - a duplicate name gives 409 `duplicate_name`.
  - **A branch's shift.** `PUT /branches/{branchId}/default-shift` (`{shiftId|null}`, returns the Branch): 422 `/shiftId` `inactive`, `not_found` or `daily_cap` against the branch's state.
  - **Assignments.** `GET /employees/{id}/shift-assignments` lists them newest first, with today's shift and where it comes from: `assignment`, `branch` or `none`. `POST` (Idempotency-Key) ends an open earlier assignment on the new start date and refuses:
    - 422 `/effectiveFrom` `overlap` when the open one starts on or after the date;
    - 422 `/shiftId` `inactive` or `daily_cap` (the employee's state);
    - 409 `night_safeguards_missing`.
  - **Settings.** `GET /attendance-settings` (grace, safeguards with completeness, who confirmed and the rule's text and source, the state rules); `PUT /attendance-settings` (grace, If-Match); `PUT /attendance-settings/night-safeguards` (items; stamped now by the caller).
  - **Consent.** `GET /employees/{id}/night-consent`; `POST` with `{action: give|revoke, date}`:
    - 409 `already_given` or `not_given`;
    - a revoke ends the employee's assignments in progress on a shift crossing the state's night window on that date;
    - a revoke is refused with 409 `night_assignment_scheduled` while such an assignment starts on or after that date.
  - **Permissions.** Reads need `attendance.view` or `attendance.manage`. Shifts, settings, safeguards and a branch's shift need all-branch `attendance.manage` (otherwise 403). Assignments and consent need `attendance.manage` covering the employee (otherwise 404, or 403 without the permission).
  - **Day facts.**
    - `AttendanceDay` gains `shift` (on the shift's working weekdays) and `marks`.
    - `late`: the first check-in after start + grace (flexi: core start + grace), on a working day of the shift that is not a holiday. At exactly start + grace it is not late; minutes are compared and seconds dropped.
    - `over_daily_limit`: worked minutes above the state cap, on the employee endpoint only (manager and attendance readers), never on `/me`.
    - `AttendanceMonth` gains `lateDays`.
  - **Today and check-in.** Both use the attendance day, so a night shift's check-out after midnight closes its check-in.
  - `Branch` gains `stateCode` and `defaultShiftId` (read-only here).
- **Deviations and defaults (IMP-074):**
  - `state_code` is derived from the state text, not set on its own, so the branch form needs no new field: a state other than the four uses "State not set".
  - No branch gets a default shift by the migration: the General shift exists, but late marks start only when HR sets a branch's shift or assigns one. Existing attendance is unchanged.
  - Revoking consent ends eligibility (spec item 4): assignments in progress end on the revoke date. Because an assignment cannot be withdrawn (only its end changes), a revoke is refused while a night assignment is scheduled after it (KL-119).
  - The night refusal is one gender-neutral 409, so neither the refusal nor any answer names gender. That the refusal happens at all shows the rule applies; this is inherent to the rule, which the assigner has to act on.
  - The 48-hour weekly limit and overtime are not checked (KL-119).
- **Test findings fixed:**
  - Punches were alternated by calendar date in the database, so a night shift's check-out after midnight was refused. Fixed by stamping the attendance day (above).
  - Calling `app.employee_state_rules` from the handlers failed because it is owner-only. The handlers now read through `app.employee_shift_days` and the tables.
  - The contract test's idempotent-operation count rose from 44 to 46 (`createShift`, `assignShift`).
  - Test corrections:
    - duplicate weekdays are refused by the contract (`uniqueItems`), so the test sends unique ones;
    - Asha without attendance rights gets 403 (no permission), as elsewhere, not 404.

    Neither weakens a check.
- **Codex review (read-only):** one High and three Medium, each assessed.
  - **High, fixed (RED first):** `app.attendance_day(tenant, employee, at)` let an unbound caller name any company. Now `app.attendance_day(employee, at)` uses the bound company and user only and requires a reader of the employee; the company-taking form `app.attendance_day_of` is owner-only. A test proves that an unbound call gets nothing, that another company and a non-reader get nothing, and that `acube_app` cannot execute `attendance_day_of`.
  - **Medium, not valid:** "flexi late counts the core start plus grace." The spec (item 5) says "flexi: after the core start + grace"; `lateAfter` does exactly that, with a unit test.
  - **Medium, kept as a conservative default:** "a consent revoked later still blocks an assignment starting before the revoke." A new night assignment needs consent in force when it is made. An assignment started before a recorded revoke date would run past it open-ended, so refusing is the safe reading; a new night assignment then needs a new consent.
  - **Medium, not valid for the API:** "DETAIL names the missing prerequisite." The handler never returns the database DETAIL. The 409 is one generic, gender-neutral problem, and a test checks that it contains no "female", "gender", "woman" or " her ".
- **Not built:** KL-119 (new). KL-93 and KL-97 updated.

## IMP-147 as built: shifts and attendance policy, screens (2026-12-16)

- **Attendance › Shifts & rules** (`/hr/attendance?tab=shifts`; `features/attendance/shifts.tsx`, `shifts-logic.ts`). The page is now "Attendance" with the tabs Corrections | Shifts & rules (design `AttendanceAdmin.dc.html` L1347; the leave policy tab stays under Leave). Readers need attendance.view or attendance.manage; the controls need attendance.manage.
  - **Shifts card:** each shift's name, sub-line and time, such as "Mon–Fri · 60 min break" and "09:00–18:00", or "(next day)" after midnight; for flexi, the core hours and "8h a day". The branches it is the default for and its source are shown. Add and Edit use the shared record editor. The API's refusals land on their fields: spread-over and daily limit (provisional default, BR-ATT-001), break, core hours, hours a day and duplicate name.
  - **Attendance rules card:**
    - "Late mark · After a 15-minute grace · recorded only, never leave or pay". The grace comes from the settings, and "Change grace" sends If-Match.
    - "Half day · Not applied (BR-ATT-001 open)".
    - "Geofence · Not used (BR-DATA-001)".
    - "Work from home · Not built (ATT-007)".
  - **State limits:** a read-only table of each state's daily limit and night hours, with its source, as the API gives them. The UI holds no rule values.
  - **Branch shifts:** each active branch's shift, as a select for managers. It is shown only with organization.structure.view (Codex Medium). Without it, a note says that each shift names its branches. A failed load shows Try again.
  - **Night-work safeguards:** the eight items as a checklist, with Complete or Not complete and who confirmed when. Managers use "Confirm safeguards". The rule text (OSH Code s.43) comes from the API, and the screen records only.
- **Employee record › Attendance:** a "Shift" card above the month (`EmployeeShift`). It shows today's shift and where it comes from ("Assigned to this person", "The branch's shift" or "No shift: no late marks") and the history table (shift, from, until or "Open-ended"). The night-work consent line reads "in force since …", "revoked on …" or "not recorded". With attendance.manage it offers:
  - "Change shift", from a date; the night-rule 409 is explained in gender-neutral words, and overlap, daily limit and inactive land on their fields;
  - "Record consent" or "Revoke consent".

  A reader without access sees no card (403 and 404 render nothing). The month itself is unchanged.
- **Calendar and day (`month-view.tsx`):**
  - a late day's cell carries a "Late" tag, which is also part of the button's name;
  - the day panel shows the marks ("Late · Over the daily limit") and a "Shift" row (name and times);
  - the month's stats gain "Late marks", noted "Recorded only, never leave or pay".
- **My profile:** the key facts gain "Work location" (the branch) and "Shift" (today's, from the person's own month, `GET /me/attendance/days`). The profile page passes the business date.
- **Branch drawer (Organisation › Branches):** each card shows "State limits", meaning its state's limits or "Not recognised / Not set: company values", and, when the shifts can be read, "Shift". With attendance.manage (`canSetShift`), the drawer has "Default shift".
  - The shift is set first with `PUT /branches/{id}/default-shift`. A refusal lands on its field and saves nothing.
  - The details follow with the version that PUT returns. If they fail, the drawer moves to the saved branch, so a retry sends the details only (Codex Medium).
  - A save that changes only the shift does not PATCH the branch. Any other save still does, as before.
- **Fixtures:** `e2e/mock-api.mjs` has four shifts with worst-case names, the state rules, settings, an employee's assignments and consent, `lateDays`, and `marks` on two days. Branches gain `stateCode` and `defaultShiftId`.
- **Seed:** `apitest.seedBrowserShifts` adds Sana Shifts (shifts@…, with attendance.view and attendance.manage for all branches, plus the directory and records) and Ishaan I (ishaan@…, an employee at the head office with no punches and no gender recorded), each with their own account (KL-115).
- **Real-API journey (`e2e/real-api/shifts.spec.ts`):**
  - Sana adds "Early …", 00:30 to 08:30 every day, and assigns it from Ishaan's record.
  - Ishaan checks in. After 00:45 company time the calendar shows one "Late" day and the day panel shows the shift and "Late". Before 00:46 the check is annotated as not late, by the rule.
  - The month says "Recorded only, never leave or pay", and the profile shows the shift.
  - That loss of pay is unchanged is proven at the API by `TestLateMarksLeaveLossOfPayUnchanged` (IMP-146). The journey has no payroll run.
- **Deviations (IMP-074):**
  - The design's dashboard shift ring is not built (optional, KL-97).
  - The design's rule wording keeps its layout. The values come from the API, and "recorded only" is added because the design implies consequences that BR-ATT-001 has not adopted.
  - The nav label "Attendance corrections" is unchanged; it opens the Corrections tab.
  - The no-access text is now "attendance", and the e2e assertion was updated to match. The page now covers both tabs, so this does not weaken the check.
- **Codex review (read-only):** two Mediums, both valid and fixed test-first.
  1. The branch list needs organization.structure.view, and the card was silently hidden on failure.
  2. The drawer's PATCH-then-PUT could leave stale state after a partial save.

  No High or Low findings.

## IMP-146 and IMP-147: Shifts and attendance policy (ATT-004, ATT-003 marks; BR-ATT-001), spec (2026-12-16)

**Sources.**
- PRD: ATT-004 "Attendance status rules" (Must, MVP, **Blocked**, L237), ATT-003 heatmap with "late" (L236), and the module acceptance "day statuses follow the approved rules" (L230). Requirements matrix rows 66-71: ATT-002, -004, -006 and -007 Blocked.
- Design:
  - `AttendanceAdmin.dc.html`, tab "Shifts & rules" (L2266-2267, panes L1347-1349, data L2279-2280: General 09:00-18:00 · 60 min lunch, Flexi core 11:00-16:00 · 8 h, US support 18:30-03:30), plus the rules card (late mark after 15 minutes of grace, early leave, geofence, WFH);
  - `Settings.dc.html` L2138-2139: shift start and end, grace, half day, geofence, WFH;
  - the branch card "Shift": `Organisation.dc.html` L2516;
  - Profile, Work location, "Shift" (L2619);
  - the Employees sheet (L2257);
  - Attendance day detail and rules (L2339, L2343);
  - the dashboard ring and timeline (`Main.dc.html` L1085-1099; KL-97).

**What BR-ATT-001 allows now.** BR-ATT-001 is still Open (decisions L52). The decisions file holds provisional defaults (L196, from `.project/research/ATTENDANCE_SHIFTS_RESEARCH_2026-12-15.md`), each a setting per branch state with its source:

| Area | Default |
|---|---|
| Week and shift | Mon-Fri; General shift 09:00-18:00 with a 60-minute break |
| Hours | At most 48 a week; a 12-hour spread-over; daily cap TN 8, KA 9, MH 10, TG 10 |
| Overtime | Paid at twice the rate, with consent, within the quarterly cap |
| Women at night | Written consent plus transport and security safeguards, or the roster is blocked |
| Late arrival | 15 minutes of grace; the late mark is only recorded, never turned into loss of pay |
| Loss of pay | Stays on calendar days |
| Sandwich rule | Off |

**Not in the decisions file, so they stay behind BR-ATT-001 or other open items:**
- the half-day threshold (the design's 4 h 30 m), early-leave and very-late half days, absent marking, missed-punch status, regularisation windows and limits, and the payroll attendance cut-off (research items 26-32, not adopted);
- geofence (BR-DATA-001), WFH limits (ATT-007) and devices (ATT-006);
- rotating rosters and the 21-day change notice;
- overtime computation and pay (a later payroll unit).

**IMP-146: API and database.**
1. **Table `shifts`.**
   - Columns: company, name, kind (fixed or flexi), start, end (may cross midnight), break minutes, working weekdays, and for flexi the core start, core end and net hours. Active flag; no DELETE.
   - On save, each shift is checked against the hours defaults. A net length above the strictest daily cap among the branches using it, or a spread-over above 12 h, gives 422 with the setting's source.
   - A new company gets "General" 09:00-18:00, 60-minute break, Mon-Fri, labelled "Provisional default (BR-ATT-001)".
2. **Branch state.** `branches.state_code` (IN-TN, IN-KA, IN-MH, IN-TG, or another ISO code). It selects the state settings: the daily cap and the women's night window (research item 17: TN 20:00-06:00, KA 19:00-06:00, MH 21:30-07:00, TG 20:30-06:00, company 19:00-07:00). An unknown state uses the company values and shows "State not set".
3. **Assignment.**
   - `branches.default_shift_id`.
   - `employee_shift_assignments`: employee, shift, effective_from, optional effective_to, with no overlap.
   - Resolution: the employee's assignment, else the branch default, else none.
4. **Women at night.** Assigning a shift that overlaps the state's night window to an employee whose recorded gender is female is refused with 409 `night_safeguards_missing`, unless both hold:
   - the company's safeguards checklist is confirmed (transport, security, and the items of research item 18; who and when are recorded);
   - the employee's written consent is recorded (date, revocable; revoking ends the assignment's eligibility).

   Consent and safeguards are recorded, not judged: the rule's text and source are shown.
5. **Day facts gain:**
   - the scheduled shift;
   - "Late" when the day's first check-in falls after start + grace on a working day of the shift (flexi: after the core start + grace);
   - "Over daily limit" (HR view only) when worked hours exceed the state cap.

   Late marks are recorded and counted per month. They never touch leave or pay (decisions L196). A night shift's punches belong to the shift's start date (research item 23, statute-based; recorded as mechanics). This replaces KL-93's midnight split for people on such a shift.
6. **Settings** (`attendance.manage`; payroll reads with `attendance.view`; matrix L88). Grace minutes (default 15). The state caps and night windows are shown read-only with their sources; changing them is an owner action through a new version.
7. **Endpoints.**
   - `GET/POST /shifts`, `PATCH /shifts/{id}`;
   - `PUT /branches/{id}/default-shift`;
   - `GET/POST /employees/{id}/shift-assignments`;
   - `GET/PUT /attendance-settings`;
   - `PUT /attendance-settings/night-safeguards`;
   - `GET/POST /employees/{id}/night-consent`.

   The day and month answers gain the `shift` and `marks` fields (additive). Everything is audited.
8. **Tests, RED first:**
   - tenant isolation;
   - the cap and spread-over refusals per state;
   - the night-shift refusal and the paths that allow it;
   - late at exactly start + grace (not late) and one minute after (late);
   - flexi core hours;
   - cross-midnight attribution;
   - resolution from the assignment, then the branch default;
   - no loss-of-pay change: a payroll run's loss of pay is unchanged by late marks (an integration test on payroll inputs).

**IMP-147: screens.**
1. **`/hr/attendance` gains the "Shifts & rules" tab** (L1347-1349):
   - Shifts card: name, sub-line and time, plus Add and Edit drawers.
   - "Attendance rules" card:
     - "Late mark · after 15-minute grace · recorded only";
     - "Half day · not applied (BR-ATT-001 open)";
     - "Geofence · not used (BR-DATA-001)";
     - "Work from home · not built (ATT-007)".
   - Night safeguards checklist.
2. **Elsewhere:**
   - the branch drawer gains state and default shift;
   - the employee record gains "Shift" with history and "Change shift";
   - My profile, Work location: "Shift" (L2619);
   - the attendance calendar shows "Late", and the day detail shows the shift (L2339);
   - the dashboard Today card may now draw the shift ring and timeline (KL-97), with no geofence chip.
3. **Tests:** Vitest RED first, mock e2e with axe, and a real-API journey: HR creates a shift and assigns it; the employee checks in late (seeded clock); the calendar shows "Late" and payroll's loss of pay is unchanged.

**Depends on:** IMP-067 (attendance, built), IMP-059 (branches) and IMP-097 (gender, built). One migration: shifts, assignments, branch columns, settings, consent and safeguards. It closes part of KL-93 and KL-97.
**Size:** L.

---

## IMP-148 and IMP-149: Google sign-in (AUTH-002, AUTH-003), spec (2026-12-16)

**Sources.**
- PRD AUTH-002 and AUTH-003 (Approved, L136-137); BR-AUTH-001 (approved, decisions L32, L97); X-12 (resolved: Google and password; Microsoft deferred).
- `docs/architecture/AUTHENTICATION_AND_GOOGLE_LOGIN.md`; ADR-007; KL-28 and KL-67.

**What exists already:**
- **Contract:** `startGoogleSignIn` and `completeGoogleSignIn` (`openapi/src/paths/auth.yaml` L255-339; intents `sign_in`, `accept_invitation` and `link_account`). They are generated but served by `Unimplemented`.
- **Provider contract and test suite:**
  - the `identity.Provider` contract (`apps/api/internal/providers/identity/identity.go`: PKCE, state and nonce helpers, an exact redirect allowlist);
  - the `identityfake` provider;
  - the `identitytest` contract suite (with tampering: nonce, audience, issuer, expiry, signature).
- **Database:**
  - migration 00004: `external_identities` (issuer plus subject, unique globally, so one Google account maps to one user in one company) and `oidc_sign_in_flows` (state hash, nonce hash, encrypted verifier, purpose);
  - 00008: `linked_epoch`, invitation token ciphertext, `app.google_ctx`, `app.app_link_google`, `app.find_external_identity` and `app.auth_accept_invitation_google`;
  - the `google` AMR in sessions and assertions (00008 L214, L329; 00013; 00055).
- **Platform and web:**
  - the rate limit `GoogleSignInPerAddress` (30 per 15 minutes);
  - audit actions `auth.oidc_sign_in_*`;
  - the invitation `methods` enum includes `google`;
  - the web invitation client accepts it, but no button is shown;
  - `.env.example`: `ACUBE_OIDC_GOOGLE_CLIENT_ID`, `_CLIENT_SECRET` and `_REDIRECT_URL` (placeholders only).

**IMP-148: API.**
1. **Adapter `providers/identity/google`:**
   - OIDC discovery and a JWKS cache, refreshed on an unknown key ID;
   - code exchange with the PKCE verifier and the client secret;
   - ID token checks: signature, issuer (normalised to `https://accounts.google.com`, because of the 00004 CHECK), audience equal to the client ID, expiry, nonce, and `email_verified` true;
   - scopes `openid email` and `prompt=select_account`;
   - the `hd` claim is never used for access (AUTH-003); *amended by D-36b (2026-12-20, Z-03): the claim is now required and checked against the company's listed domains, in addition to the link, never in place of it;*
   - vendor types stay inside the adapter.
2. **Fake OIDC provider for tests.**
   - A local deterministic OIDC server (`httptest`: discovery, JWKS, token and an auto-consent authorize page) runs the `identitytest` suite against the real adapter in CI.
   - The browser-test server can start with an issuer override only when `ACUBE_ENV` is `test` or `dev`; startup refuses it otherwise.
   - No real Google credentials are needed in CI.
3. **Handlers.**
   - **Start.**
     - Stores a flow row: hashes, the sealed verifier and a 10-minute expiry.
     - Sets a `__Host-` HttpOnly, Secure, SameSite=Lax cookie holding the state, compared at the callback (login-CSRF defence).
     - `returnTo` must be relative.
     - `accept_invitation` needs the invitation cookie, which `inspectInvitation` now sets (closes KL-67).
     - `link_account` needs a live session and the recent-authentication rule used for other security changes.
   - **Callback.**
     - Consumes the flow once, compares the cookie, then calls `Complete`.
     - `sign_in`: `find_external_identity`, then an active user and company, then the company's switch (point 5), then the same two-step policy as a password sign-in, then session rotation.
     - `accept_invitation`: the verified Google email must equal the invitation's email, ignoring case (a recorded security default), before `auth_accept_invitation_google`.
     - `link_account`: `app_link_google`, plus a mandatory security notification.
   - **Failures.** An unknown identity, an unverified email, a disabled user or a mismatch all redirect to `/sign-in?error=google` with one generic message. Nothing is ever provisioned, and a matching domain or email alone never links. The failure is audited without the email.
4. **New contract operations:**
   - `GET /auth/sign-in-methods` (public): `{google: bool}`, true only when the server is configured;
   - `DELETE /me/google-identity`: needs recent authentication and an existing password, else 409 `last_sign_in_method`; audited; the epoch trigger ends Google-based sessions.
5. **Company switch `googleSignInAllowed`.** Added to organization settings, default on (a recorded default; `organization.settings.manage`). When off, Google sign-in and invitation acceptance are refused for that company's users and `methods` leaves out `google`.
6. **Configuration is an owner action.** The owner (or operator) creates the Google Cloud OAuth web client and consent screen, registers each environment's exact redirect URI, and puts the client ID and secret in the deployment's secret store. Nothing is committed: no secrets in the repository, and logs never carry the secret, code, token or verifier. Without configuration, the API answers `methods` without Google, and the start endpoint redirects with the generic error. KL-28 is partly resolved and records the remaining owner action.
7. **Tests, RED first:**
   - the contract suite against the adapter and the local provider;
   - integration tests for each intent;
   - an unknown identity never provisions; an email domain never grants (AUTH-003);
   - an identity linked in company A cannot reach B;
   - state, cookie and flow replay;
   - an open `returnTo`;
   - a suspended company, a disabled user, the company switch off;
   - two-step continuation;
   - the rate limit;
   - unlinking the last method.

**IMP-149: screens.**
1. **Sign-in page.** "Continue with Google" appears, only when `sign-in-methods` says so. There is no Microsoft "Single sign-on" tab (X-12; the design's `Login.dc.html` L1227-1245 draws Microsoft, overruled under IMP-074). Generic error text.
2. **Invitation page.** "Accept with Google" (KL-67).
3. **Profile › Security.** "Google account": Linked (the email at link) with "Unlink", or "Link Google account".
4. **Tests:** Vitest RED first, mock e2e with axe, and a real-API journey against the fake OIDC provider: invite, accept with Google, sign out, sign in with Google; and an unlinked Google account gets the generic error.

**Depends on:** migrations 00004, 00008, 00009 and 00013 (built). One small migration: the organization settings column and any new audit actions. Blocker for production use: real client credentials are an owner action (not a code blocker).
**Size:** L.

---

## IMP-150 and IMP-151: Integrations page (ADM-001), spec (2026-12-16)

**Sources.**
- Design: `Integrations.dc.html` (`DESIGN_SPEC_INTEGRATIONS.md`): the cards at L1179-1184 and L2247-2254, the templates at L1185-1337.
- PRD: ADM-001 (Should, MVP, L387) and ADM-002 (Blocked, L388).
- Decisions:
  - BR-INT-001 is open: "Recommended for MVP: none beyond Google sign-in and email" (decisions L40).
  - BR-AUTH-001 approves Google.
- Matrix L85: org_admin "V E a" only.
- IMP-135 and IMP-136 built the email templates, at `/admin/settings/email-templates`.

**Overrides (IMP-074):**
- Matrix L85 wins over the design's superadmin-only "Platform" page. The page is for all-branch `organization.settings.manage` holders, inside the company.
- No sample "Connected" states.
- No "Connect", "Configure", "Upload" or "API keys" actions: none is designed or required, and no vendor is chosen.
- Template rules stay as IMP-135 point 4: subject and opening line only, three placeholders, one design.

**IMP-150: API.**
1. **`GET /integrations`.** The registry is a fixed catalogue in code; no table is needed. Each entry has a key, name, category, status (`available`, `not_configured`, `not_available`), a reason code and a source, plus a detail object.
   - **Google sign-in** (Sign-in):
     - status: `available` when the server is configured and the company switch is on; `not_configured` with "Set up by the operator" otherwise;
     - detail: the switch, plus the number of the company's users with a linked Google account (a count only).
   - **Email delivery** (Notifications): status from `outgoingEmail.delivery` ("Console (demo)" or "Not configured"; never "Connected"). Detail: the last 7 days' deliveries by state (queued, accepted, failed, suppressed by reason) from a definer summary over `notification_deliveries`, with no recipients, subjects or bodies.
   - **Bank advice file** (Payroll): `available`, "Generic bank advice, exported from a paid payroll run". The link to payroll runs is shown only to `payroll.runs.view` holders. A bank-specific (HDFC) format is "Not available".
   - **Not available, each with its reason:**
     - Microsoft 365 sign-in (Deferred, AUTH-015);
     - Microsoft Teams and Slack (Deferred, NOTIF-004);
     - eSSL biometric devices (ATT-006 Blocked, BR-INT-001);
     - HDFC salary file (PAY-011 Blocked, BR-INT-001);
     - TRACES (BR-INT-001; no statutory file purpose);
     - Jira Cloud ("Not planned": TIME-002 approved manual references).
2. **`PUT /organization-settings` (existing) carries `googleSignInAllowed`** (IMP-148 point 5), so this page edits it with If-Match. No new write endpoint.
3. **`POST /notification-settings/templates/{type}/test`** (ADM-001's "Send test"):
   - sends the template with fictional sample values to the caller's own sign-in email only, through the encrypted outbox;
   - in the demo it goes to the console sink, and the answer says so;
   - at most 5 an hour per user;
   - audited `notification.template_tested`, with the type only;
   - a mandatory type may be tested.
4. **Tests, RED first:**
   - permission (an all-branch settings manager only; hr, payroll and platform get 403);
   - no "Connected" state anywhere without configuration;
   - the delivery summary is company-scoped and holds no personal data (DB test);
   - the test email goes only to the caller and is rate-limited;
   - the bank-advice link is hidden without `payroll.runs.view`.

**IMP-151: screens.**
1. **`/admin/integrations`** under Admin › Integrations, with the header tabs "Integrations" and "Email templates" (L1176-1177; real counts).
2. **Integrations tab:**
   - a card grid (`auto-fill` with a 330px minimum; L845): tile, name, category, a status pill with text, a description that states only what is true, and a footer with the detail and at most one link;
   - "Not available" cards carry the reason and the decision or requirement ID, in a neutral tone;
   - the Google card has the "Allow Google sign-in" switch.
3. **Email templates tab.** The IMP-136 component moves here unchanged, plus "Send test". `/admin/settings/email-templates` redirects, and the Settings tab link points here.
4. **Tests:** Vitest RED first, mock e2e with axe, and a real-API journey: an administrator opens Integrations, sees Email "Console (demo)" with this week's counts and Google "Not configured" (CI), sends a test email (console), and turns Google sign-in off and on.

**Depends on:** IMP-135 and IMP-136 (built) and IMP-148 (the switch and the configured state; without it the Google card shows `not_configured` and the switch is left out). The payroll bank advice (built). One small migration: the delivery-summary definer function and the audit action.
**Size:** M.

---

## IMP-148 as built: Google sign-in, API and database (2026-12-16)

Built to the IMP-148 and IMP-149 spec. Test-first where recorded:
- the adapter tests failed first to build ("no non-test Go files");
- `ACUBE_MIGRATE_TO=68 bash db/scripts/test.sh` failed only `93_google_sign_in.sql` ("column google_sign_in_allowed does not exist");
- the config tests failed to build (`c.Google undefined`).

The authn handlers, the signer's two Google methods and the database layer were written before their integration tests (not RED-first). Those tests then found five test-setup faults and no handler fault: the fixture link for Bala, `disabled_at`, the two-step `otp` field, an absolute `returnTo` answered by the handler rather than the validator, and the expiry backdating.

- **Adapter `providers/identity/google`** (standard library only; nothing installed):
  - **Discovery:** cached for an hour. It must name the configured issuer, with https endpoints (plain http only for a loopback test issuer).
  - **`Begin`:** scope `openid email`, `prompt=select_account`, S256 PKCE, and a fresh state, nonce and verifier. The redirect must be on the exact allowlist.
  - **`Complete`, the exchange:** state compared in constant time. The code exchange sends the client secret and the verifier. A 5xx or network failure is a retryable `ErrUnavailable`; any other refusal is `ErrInvalidToken`.
  - **`Complete`, the ID token must be:**
    - RS256 with a known `kid`, with one key-set refresh on an unknown `kid` (Google rotates its keys);
    - from the issuer (or `accounts.google.com` for Google);
    - for the client ID as audience (an array needs `azp` to be the client);
    - unexpired, with `iat` at most 5 minutes ahead;
    - for the nonce, compared in constant time;
    - for a subject of 1-255 characters, with `email_verified` true or "true".
  - **Recording:** the identity is always recorded under `https://accounts.google.com` (the 00004 CHECK), even against the test provider. `hd` is never read (amended by D-36b, Z-03: now checked against the company's domain list as well as the link) (AUTH-003). Errors never carry the secret, code, token or verifier.
- **Test provider `googlefake`:** a local OpenID provider on `httptest`, with its own RSA keys. It serves:
  - discovery and JWKS;
  - a token endpoint with client authentication, and single-use codes bound to the redirect and the PKCE challenge;
  - an authorization page titled "Test sign-in provider", which says it is not Google.

  Tampers: wrong nonce, audience or issuer, expired, bad signature, `alg` none, HS256, unknown key, a second audience. The `identitytest` contract suite runs against the real adapter over it.
- **Migration `00069_google_sign_in.sql`:**
  - **The switch.** `organization_settings.google_sign_in_allowed`, on by default (a recorded default). `app.find_external_identity` and `app.auth_inspect_invitation` follow it: with the switch off there is no Google method and no Google sign-in.
  - **`app.auth_invitation_google_context(token)`** (acube_auth): the invitee and email of an open invitation, while the company allows Google.
  - **`app.auth_accept_invitation_google`** gains the Google email. It must equal the invitation's, ignoring case, and is kept as `email_at_link`.
  - **`app.app_link_google`** gains the email and the switch check. It audits `auth.identity_linked` and sends the mandatory `security.google_linked` email.
  - **New `app.app_unlink_google(reauth)`** (acube_app). It checks, in order: binding, company lock, re-authentication (`refused`), a link (`not_linked`), a password (`last_method`). Then it removes the link, ends the person's other sessions, audits `auth.identity_unlinked` and sends `security.google_unlinked`.
  - **Notifications.** Types 43 and 44: system, mandatory email, link `/me/profile/security`.
  - **Down.** Guarded; it restores the 00008 and 00009 functions.
  - **Catalogue fingerprint:** `405 311a2decb7055fdd68989ec17c837f0e`.
- **Endpoints:**
  - **`GET /auth/oidc/google/authorize?intent=sign_in|accept_invitation[&returnTo]`.**
    - Stores the flow for 10 minutes: state and nonce hashed; the verifier, nonce and return path sealed with the field cipher.
    - Sets `__Host-acube_oidc_state` (HttpOnly, Secure, Lax, 600 s).
    - `accept_invitation` needs `__Host-acube_invitation`. `inspectInvitation` now sets that cookie, sealed, for at most 30 minutes, when Google is offered (closes KL-67).
    - `link_account` stays in the enum for compatibility and starts nothing.
    - Without the operator's client, or with a `returnTo` that is not a plain application path, nothing starts: 302 `/sign-in?error=google`.
  - **`GET /auth/oidc/google/callback`.**
    - Clears the state cookie and compares it with the state in constant time.
    - Consumes the flow once (`DELETE … RETURNING`), then calls `Complete`.
    - `sign_in`: only an active user of an active company that allows Google, whose identity is already linked. It goes through the same `auth_sign_in` as a password. When two-step is needed it redirects to `/sign-in?step=two-step` with the challenge cookie.
    - `accept_invitation`: the email must match, in Go and again in the database.
    - A link returns to `/me/profile/security?google=linked` or `?google=error`.
    - Every refusal is one generic redirect. A refusal of a known account records `auth.oidc_sign_in_failed`, without the email. Logs carry a category only.
  - **`GET /auth/sign-in-methods`** (public, sign-in limit): `{google}`.
  - **`GET /me/google-identity`:** `{linked, emailAtLink, linkedAt, available, hasPassword}`; never the subject.
  - **`POST /me/google-identity/link`** (CSRF; re-authentication by password or authenticator code; wrong credentials give 422 and count per session, credential-recovery limit).
    - 409 `google_unavailable` or `already_linked`.
    - Otherwise `{redirectUrl}` with the state cookie. The callback must come back with the same session.
  - **`DELETE /me/google-identity`** (re-authentication): 409 `not_linked` or `last_sign_in_method`, else 204.
  - **`OrganizationSettings.googleSignInAllowed`:** changing it needs all-branch `organization.settings.manage` (403 otherwise).
- **Configuration (an operator action, KL-28):**
  - `ACUBE_OIDC_GOOGLE_CLIENT_ID`, `_CLIENT_SECRET` and `_REDIRECT_URL` are set together or not at all.
  - The redirect must be the public origin plus `/api/v1/auth/oidc/google/callback`.
  - `ACUBE_OIDC_GOOGLE_ISSUER_OVERRIDE` names a test issuer (loopback http allowed) and is refused in production.
  - `.env.example` now leaves them commented out, so a copied file keeps Google off.
  - The integration tests and the browser-test and demo servers start `googlefake` in process. No real client or network call is used anywhere.
- **Deviations and defaults (IMP-074):**
  - **Linking starts from `POST /me/google-identity/link`,** not the GET intent `link_account`. A GET cannot carry the CSRF token or the re-authentication the spec asks for. `link_account` is kept in the contract enum, because removing it is a breaking change, and the handler refuses it.
  - **Unlink ends the person's other sessions.** Sessions do not record how they began, so "end the Google-based sessions" (spec point 4) is done for all the others. The spec's "epoch trigger" does not exist for identities.
  - **The Google security emails are mandatory,** like the exit-case decisions: the list of mandatory types in `84_notifications.sql` gains the two.
  - **The demo and browser-test servers offer Google** through the test provider, so the IMP-151 journey sees Google configured (the test provider), not "Not configured".
  - **The public `GET /auth/sign-in-methods`** is added to the contract checker's public allowlist (`openapi/scripts/check-contract.mjs`).
- **Existing tests changed for the new signatures (not weakened):**
  - `09_credentials.sql` and `24_invitation_acceptance.sql` pass the Google email;
  - `10_platform_catalog.sql` names the two new functions and the new fingerprint;
  - `14_employee_changes.sql` and `16_audit_events.sql` list `auth.identity_unlinked` among the database's names;
  - `84_notifications.sql` lists the two new mandatory types.
- **Codex review (read-only, with the 15-point OIDC and account-linking threat checklist):** no Critical, High or Medium findings; every checklist item holds, with evidence. One Low: there was no test for a callback after the flow expired. Valid, fixed: `TestAnExpiredGoogleFlowIsRefused` now backdates a flow and confirms the generic redirect, no session and the flow gone. It passed at once, because the consume query already refused expired flows.

---

## IMP-149 as built: Google sign-in, screens (2026-12-16)

Built to the IMP-148 and IMP-149 spec, on the IMP-148 API (commit `9cdf4b0`).

**RED first.** Before the screens existed, `npx vitest run features/auth features/security` failed with 2 suites unresolved (`google-client.test.ts`, `google-section.test.tsx`) and 4 failing tests (sign-in and invitation forms). The mock e2e spec `google-pages.spec.ts` and the real-API journey `real-api/google.spec.ts` were written after the screens, so they are not RED-first. The journey passed on its first run.

- **Sign-in (`/sign-in`):**
  - "Continue with Google" appears below the password form, after an "or" divider, only when `GET /auth/sign-in-methods` says Google is offered. Any failure of that call counts as "off".
  - The link is a plain navigation to `/api/v1/auth/oidc/google/authorize?intent=sign_in`.
  - A failed Google sign-in comes back as `?error=google` and shows one generic notice: "Couldn't sign you in with Google". It never says whether the account exists.
  - `?step=two-step` opens the two-step step after a Google sign-in, offering the authenticator code and a recovery code.
  - Both query values are read as fixed enums, then removed from the address bar.
- **Invitation (`/invitation`):** "Accept with Google" appears when the server lists `google` among the invitation's methods. The line under it reads "Use the Google account for {email}. Its email must be verified." The server set the sealed invitation cookie when the link was checked (KL-67, closed).
- **My profile › Security, Google account card** (`google-section.tsx`):
  - The status pill reads "Linked", "Not linked" or "Not available".
  - When linked, the card shows the account email at link time and "Linked on". The Google subject is never shown.
  - "Link Google account" and "Unlink" each open a re-authentication form: current password, or a 6-digit authenticator code when two-step is on. Wrong credentials show on the field.
  - "Continue to Google" follows the server's `redirectUrl` only when it is https, or http on a loopback host.
  - On return, `?google=linked` or `?google=error` shows "Google account linked" or "That Google account couldn't be linked".
  - Unlinking shows the page notice "Google account unlinked. Your other sessions were signed out."
  - "Unlink" is not offered without a password: the card says "Google is your only way to sign in, so it stays linked" and how to set a password.
  - Not available: "Google sign-in is not set up for your company".
  - The shared pieces of the security page moved to `features/security/parts.tsx` unchanged.
- **Mock API and evidence:**
  - `e2e/mock-api.mjs` offers Google on the sign-in and invitation pages, and a linked account for the security page.
  - `google-pages.spec.ts` checks the three screens at every size and theme with axe, and writes `evidence/google/`.
- **Real-API journey (`real-api/google.spec.ts`).** It runs against the local test provider; no real Google is used. Each run invites its own fictional accounts (KL-115).
  - The first account accepts an invitation with Google, using the email in capitals: case is ignored. Google then stays linked as the only method. It signs out and signs back in with Google.
  - The second account activates with a password. It links Google from Profile; a wrong password is refused first.
  - An unlinked Google account then gets the generic error. The linked one signs in with Google and unlinks with the password.
- **`docs/development/LOCAL_DEMO.md`** records the demo's Google sign-in (the test provider) and the operator's steps for real Google:
  - create the OAuth web client;
  - register `{origin}/api/v1/auth/oidc/google/callback`;
  - set the three `ACUBE_OIDC_GOOGLE_*` values.

  No credential is written anywhere.
- **Deviations and defaults (IMP-074):**
  - The design draws Google as a "Google Workspace" card with "Connect" on the Integrations page (`Integrations.dc.html` L2254). Here Google is a sign-in method on the sign-in, invitation and security screens; the company switch lives on the Integrations page (IMP-151).
  - After a Google sign-in that needs two-step, the web offers the authenticator code and a recovery code. These are the methods a person with two-step on has.
  - The demo and browser-test servers offer Google through the test provider, so Google shows as available there.
- **Codex review** (read-only, 10-point checklist): no findings; every item holds.

---

## IMP-150 as built: Integrations page, API (2026-12-16)

Built to the IMP-150 spec.

**RED first:**
- `ACUBE_MIGRATE_TO=69 bash db/scripts/test.sh` failed only `94_integrations.sql` ("function app.notification_delivery_summary(integer) does not exist").
- The Go integration tests (`activity/integrations_integration_test.go`) were written before the handlers, but were first run after the handlers existed, so no Go RED run is recorded.
- The database run found one fault the design missed: every outbox row needs a source (00012's `outbox_source` trigger refused the first draft with ACB04). A test is now its own source (`source_kind = 'template_test'`, a fresh ID).

- **Migration `00070_integrations.sql`:**
  - **`app.notification_delivery_summary(days)`** (acube_app; all-branch `organization.settings.manage`, else 42501; 1-31 days, else 22023). It returns the bound company's email deliveries in the window by state. For a suppression it gives the reason code only, and only one of the four codes `app.notify` writes. Never a recipient, subject, body or provider text.
  - **`app.google_linked_user_count()`** (acube_app, same right): how many of the company's active users have a Google link, as a count only.
  - **`app.app_send_template_test(type)`** (acube_app, same right):
    - an unknown type, or one that sends no email, is 22023;
    - with no mailer key it answers `not_configured` and queues nothing;
    - otherwise it queues one encrypted outbox row of the new kind `template_test`, to the caller's own sign-in email, and creates no notification;
    - the subject is "[Test] " plus the saved subject, with the fictional sample values `{first_name}` = Divya (as the IMP-136 preview) and `{company}` = the company's name;
    - it audits `notification.template_tested` with the type only (a new database-written name).
  - The outbox kind check gains `template_test`. The guarded Down removes the kind's rows, the functions and the name.
  - **Catalogue fingerprint:** `408 6c004de897aa236f54ebb2c0dc15ab46` (+3: 405 to 408).
- **Endpoints** (both for all-branch `organization.settings.manage` holders; others get 403):
  - **`GET /integrations`:** a fixed catalogue in code, in this order.
    - **Google sign-in** (AUTH-002). `available`/`in_use` when the operator has set up the client and the company allows it. `not_configured`/`company_off` when the company turned it off. `not_configured`/`operator_setup` without the client. Detail: `configured`, `allowed`, `linkedUsers`.
    - **Email delivery** (KL-28). `available`/`console_demo` with a mailer key, else `not_configured`/`operator_setup`. Detail: `delivery`, plus the last 7 days' counts by state and the suppressions by reason.
    - **Bank advice file** (PAY-011). `available`/`generic_export`. Detail: `format: generic`, and `canOpenRuns` (all-branch `payroll.runs.view`, `manage` or `approve`, as the runs pages need).
    - **Not available, each with its reason and source:** Microsoft 365 sign-in (deferred, AUTH-015); Microsoft Teams and Slack (deferred, NOTIF-004); eSSL biometric devices, HDFC salary file and TRACES (blocked, BR-INT-001); Jira Cloud (not planned, TIME-002).
    - No state reads "connected".
  - **`POST /notification-settings/templates/{notificationType}/test`:**
    - 404 for an unknown type or one that sends no email;
    - 409 `email_not_configured` without outgoing email;
    - 200 `{delivery: console}` otherwise;
    - at most 5 an hour per user: rule `template-test-per-user` under `standard-write`, through the new `authn.Handlers.Limit`. Every attempt by an allowed caller counts, refused ones included. Over the limit it is 429 with Retry-After.
  - The company switch is the existing `PATCH /organization/settings` field `googleSignInAllowed` (IMP-148). No new write.
- **Demo mailer:** the demo console prints a template test as "template test for {email}: {subject}".
- **Deviations and defaults (IMP-074):**
  - **Who opens the page:** matrix L85 (org admin) wins over the design's superadmin-only "Platform" page.
  - **What the catalogue shows:** no sample "Connected" states, and no Connect, Configure, Upload or API keys (BR-INT-001 open; no vendor chosen).
  - **Google when the company turned it off:** the status is `not_configured` with the reason `company_off`, not `operator_setup`. The spec's single "Set up by the operator" applies only when the client is missing.
  - **Bank advice wording:** "approved or paid payroll run", which is what `exportPayrollBankAdvice` allows. The spec says "a paid payroll run".
  - **Limit counting:** the per-user limit counts every attempt, not only queued tests. A recorded default.
  - **Sample name:** "Divya", the IMP-136 preview's sample, so the test email matches the preview.
- **Tests:**
  - **Database `94`:** the grants; this company's deliveries only, by state and reason code; free text never returned; the window limits; the linked count (disabled users not counted, another company not counted); the right (a branch-limited manager and a person without it get 42501); the template test (not configured, queued, encrypted, to the caller only, no notification, audited with the type only, a mandatory type allowed, unknown and non-email types refused).
  - **Integration (4 tests):**
    - `TestIntegrationsCatalogue`: no client and no key; then a key with the counts; then payroll rights.
    - `TestIntegrationsGoogle`: configured, then turned off by the company.
    - `TestIntegrationsPermission`: a branch-limited manager, HR and payroll get 403 on both, and nothing is queued.
    - `TestSendTemplateTest`: 409 without a key; the saved subject with the sample values, delivered by the real mailer to the demo console; the audit row; a mandatory type; an unknown type (404); then 429 on the sixth attempt.
- **Codex review** (read-only, `codex exec -s read-only`): all 9 checklist items hold. One finding, accepted: Medium, the delivery summary did not filter by channel. It was harmless today, because 00007 allows only `email`, but it was fixed with `d.channel = 'email'`. The check constraint means no other channel can be inserted to test it.

## IMP-151 as built: Integrations page, screens (2026-12-16)

Built to the IMP-151 spec on the IMP-150 API.

- **`/admin/integrations`** (menu Administration › Integrations, Plug icon; all-branch `organization.settings.manage`, others get the no-access state; the API checks again):
  - The page has the tabs "Integrations" and "Email templates" (a tab nav named "Integrations sections").
  - **The card grid:** auto-fill, with a 330px minimum.
  - **Each card:** an article named by its title; the category; a status pill; one sentence on what it does; a footer line.
  - **Status pills:**
    - "On" (ok), "Turned off" (neutral), "Not set up" (info) with "Set up by the operator";
    - "Demo console" (info), with "no email provider is connected" and the last 7 days' counts;
    - "Available" for the bank advice, with its "Payroll runs" link only when `canOpenRuns`;
    - "Not available" (neutral) with the reason and "Source: …".
  - **The Google card:** when the operator has set Google up, it carries the "Allow Google sign-in" switch. It reads the settings for their ETag, then sends `PATCH /organization/settings` with If-Match, and reloads the catalogue after a confirmed change, so the card shows only what the server returned. A stale answer (412) says to try again.
  - **The email card:** links to Email templates.
- **`/admin/integrations/email-templates`:** the IMP-136 editor, moved here.
  - **"Send test"** sends the saved template of the selected type to the caller (`POST …/test`). The answer says "Test sent to your email": the subject with sample data, to the demo console. A 409 `email_not_configured` says that no outgoing email is set up, and a 429 says to try again in N minutes.
  - **`/admin/settings/email-templates`** redirects here.
  - The Settings section's "Email templates" tab and the notification settings' "Edit email templates" link point here.
- **Deviations (IMP-074):**
  - **Who sees the page:** the design's Integrations page is a superadmin "Platform" page; here it is the company administrator's (matrix L85).
  - **Card controls:** no Connect, Configure, Upload or API-key controls, and no sample "Connected" cards (BR-INT-001 open).
  - **"Send test" placement:** the editor's header, for the saved template, not the unsaved draft.
  - **Card links:** they use the link token (`text-ac-link`), because the primary colour failed axe contrast in the dark theme.
  - **The real-API journey's Google state:** Google is "On" because the browser-test server runs the local test provider (googlefake). The demo without the operator's client shows "Not set up".
- **Codex review** (read-only): checks 1, 4, 5 and 6 hold. Three findings, all accepted and fixed:
  - **Medium, menu scope:** the menu showed Integrations to a branch-scoped `organization.settings.manage` holder, and the page then refused them.
    - Menu items gain `allBranches`, which counts only `scope: all` grants. The Integrations item uses it.
    - Test: a branch-scoped grant gets no item (RED, then green).
    - The API was always the guard.
  - **Medium, Google switch after a confirmed change:** if the refresh after the change failed, the switch kept its old value while the page reported success.
    - The card now takes the value the server confirmed, and a signed-out refresh goes to sign-in.
    - Test: the refresh fails (RED, then green), plus a stale (412) test.
  - **Low, Send test coverage:** added tests that the button is disabled while sending, that the request carries no recipient and nothing asks for one, and that a 429 gives the minutes from Retry-After. They passed at once on the existing behaviour, so they add coverage and were not RED.

---

## Owner decisions of 2026-12-16: the build plan (IMP-152 to IMP-188), spec (2026-12-16)

**Sources.** `.project/OWNER_DECISIONS_2026-12-16.md` (the 30 answers, "item N" below, and the two directives at its end); BUSINESS_RULE_DECISIONS "Owner decisions of 2026-12-16". The Karnataka check the owner asked for (item 4) is `.project/research/KARNATAKA_POLICY_RESEARCH_2026-12-16.md`, written by a separate research pass. It was committed after these specs were first written (d416af9); the owner then answered seven follow-ups ("F1" to "F7", section "Follow-up answers after the research" of the decisions file, 99a8e37), which supersede the earlier items where they differ and are folded into the specs below. Any remaining shortfall against the research is flagged on the settings screen, never silently raised or lowered.

**Rules for every unit below.**
1. **Settings, not code.** Every value is a company setting with the owner's answer as its starting default, kept through the IMP-152 framework: versioned, audited, its source shown ("Owner decision 2026-12-16 (item N)"), statutory values tagged "Provisional: CA to confirm" (or the legal adviser), no compliance claim.
2. **Owning role and screen.** Each spec names the settings screen and the permission that edits it. An org admin can lock it with a reason; the owning role then sees it read-only.
3. **Periods.** A value used by an approved or closed period (payroll run, settlement, leave year, tax year, approved timesheet week) is not rewritten: a change takes effect from the day after the last closed period, as a new version, and consumers that look at a past date read the version in force on that date.
4. **Method.** RED first (database tests with `ACUBE_MIGRATE_TO`, Go integration tests, Vitest), then the gates of IMP-146 to IMP-151: migrations, data dictionary and `--check`, catalogue fingerprint, OpenAPI bundle, generate and check, `go test -tags integration -p 1 -count=1 ./...`, web Vitest, tsc, lint, build, mock e2e with axe, real-API journeys in small groups. A read-only Codex review per unit. Each unit's tests change the setting and prove the new value is used, and that a locked setting is refused (409 `setting_locked`).
5. **Order** (one spec per unit pair; the IMP numbers are reserved in this order): IMP-152 framework; IMP-153 BR-INT-001 follow-up; IMP-154/155 leave policy; IMP-156/157 attendance half day and "Absent?"; IMP-158/159 approval reminders, escalation and delegation; IMP-160/161 timesheet deadline and rules; IMP-162/163 pay cycle and salary structure template; IMP-164/165 loans; IMP-166/167 claims; IMP-168/169 accessories stock; IMP-170/171 Aadhaar last 4 digits (F6, in place of the encrypted full number); IMP-172/173 SMTP email and the mailer loop; IMP-174/175 company legal details; IMP-176/177 Policies page; IMP-178/179 statutory outputs; IMP-180/181 saved reports; IMP-182/183 appraisals; IMP-184 the real-API suite in one run (KL-115); IMP-185/186 retention settings and the erasure tool (F7); IMP-187/188 the EPF wage ceiling update (F4, verified).

### IMP-152: Policy settings framework (owner directives of 2026-12-16), spec

**Goal.** One framework for every policy setting: a version history with its source, an org admin's lock with a reason, an automatic lock for closed periods and changes that take effect from a later date. It is retrofitted onto the existing settings stores rather than duplicating them (DRY): each store keeps its table, handler and screen; the framework adds history, locks and the overview.

**The existing stores (one setting area each):**

| Area key | Store | Owner permission (all branches) | Screen | Period |
|---|---|---|---|---|
| `organization` | `organization_settings` | `organization.settings.manage` | Admin › Settings › Security | none |
| `notifications` | `notification_settings` | `organization.settings.manage` | Admin › Settings › Notifications | none |
| `attendance` | `attendance_settings` (+ `shifts`) | `attendance.manage` | Attendance › Shifts & rules | payroll month |
| `leave` | `leave_settings` (+ `leave_types`) | `leave.manage` | Leave › Policy | payroll month |
| `payroll` | `payroll_settings` (+ `salary_components`) | `payroll.settings.manage` | Payroll › Settings | payroll month (statutory) |
| `exits` | `exit_settings` | `exits.manage` | HR › Exits › Settings | none |
| `onboarding` | `onboarding_settings` | `onboarding.manage` | HR › Onboarding settings | none |
| `helpdesk` | `helpdesk_settings` | `organization.settings.manage` | Help desk › Settings | none |
| `projects` | `project_settings` | `projects.master.manage` | (API only today) | none |

Later units add their own areas to the same catalogue (leave policy, timesheets, approvals, claims, loans, legal details and the rest).

**Database (migration 00071).**
1. **`app.policy_setting_areas`** (platform catalogue, read-only to `acube_app`): key, title, store table, the tables a lock covers, owner permission, period kind (`payroll_month` or `none`), whether it holds statutory values, the default source text, the web path of its screen, sort order.
2. **`policy_setting_versions`** (per company, append-only; never updated or deleted): area, version (1, 2, ...), the values as JSON (the store row without tenant, who, when and version columns), `effective_from` (null for the baseline: "from the start"), source, changed by (null for a default), changed at.
   - Written only by a definer AFTER INSERT OR UPDATE trigger on each store (`app.record_policy_setting_version`, the area as its argument). A write that changes no value records nothing.
   - The migration records each existing store row as version 1 with its area's default source.
   - `effective_from` of a change is the later of the company's today and the day after the area's closed period (below).
3. **`policy_setting_locks`** (per company): area, reason (3 to 500 characters), locked by and at, and once unlocked: unlocked by, at and the unlock reason. One open lock per area. Written only by `app.lock_policy_setting(area, reason)` and `app.unlock_policy_setting(area, reason)` (definer; all-branch `organization.settings.manage`, else 42501; unknown area or a bad reason 22023), which answer `locked`, `already_locked`, `unlocked` or `not_locked` and audit `policy_setting.locked` and `policy_setting.unlocked` (area and reason).
4. **Lock guard.** A BEFORE INSERT, UPDATE or DELETE trigger on every table an area's lock covers (`app.policy_setting_lock_guard`) refuses a bound user's write while the area is locked, with SQLSTATE `ACB11`. Owner-level work (migrations, a new company's defaults) is not refused.
5. **Closed periods.** `app.policy_closed_through(area)` (bound company): for `payroll_month`, the last day of the latest regular payroll run that is approved or disbursed; otherwise null.
6. **Reader.** `app.policy_setting_version_on(area, day)`: the values in force on a day (the latest version whose `effective_from` is null or on or before it).

**API.**
- **`GET /policy-settings`**: every area the caller may see (all-branch holders of its owner permission, and org admins; none gives 403). Each item: key, title, statutory flag, the current version, `effectiveFrom`, source, who changed it and when, `lock` (reason, by, at) or null, `closedThrough` (the date and its basis) or null, `canEdit` (owner permission and not locked), `canLock` (org admin), and the screen's path.
- **`GET /policy-settings/{area}/versions`**: the history, newest first, with each version's values, `effectiveFrom`, source, who and when. Same visibility; an unknown or hidden area is 404.
- **`POST /policy-settings/{area}/lock`** and **`POST /policy-settings/{area}/unlock`**, body `{reason}`: org admins only (403 otherwise); 409 `already_locked` or `not_locked`; 422 for the reason. They answer the area.
- **Every existing settings write** (`updateOrganizationSettings`, `updateNotificationSettings`, `updateAttendanceSettings`, `confirmNightSafeguards`, the shift writes, `updateLeaveSettings`, the leave type writes, `replacePayrollSettings`, the salary component writes, `updateExitSettings`, `updateOnboardingSettings`, `updateHelpdeskSettings`, `updateProjectSettings`, `updatePlannerSettings`) answers 409 `setting_locked` while its area is locked: `ACB11` is translated once, in `module.Translate`.
- **Attendance reads the grace in force on each day** (the first consumer of `effective_from`): a change of grace never changes a past day's late mark.

**Screen.** **Admin › Policy settings** (`/admin/policy-settings`), for org admins and the owning roles (each sees only its areas): a card or row per area with its version, "Applies from", source, who changed it, a "Provisional: CA to confirm" tag on statutory areas, "Locked by {name}: {reason}" or "Not locked", the closed-period line ("Payroll is approved up to 30 Nov 2026: changes apply from 1 Dec 2026"), "History" (a drawer with each version's values) and "Open settings". Org admins get "Lock" and "Unlock", each asking for a reason. The owning screens show a shared lock notice ("Locked by {name}: {reason}. Ask an org admin to unlock it.") and read-only controls while locked, and the API's 409 `setting_locked` is explained the same way.

**Lock behaviour.** Admin lock: as above. Period lock: automatic, through `closedThrough`; it never refuses a change, it dates it.

**Tests (RED first).**
- Database: the catalogue and grants (`acube_app` cannot write versions or locks); the baseline versions; a change records one version with who, when and source, and no version without a change; `effective_from` after an approved run; the lock functions (permission, reason, already locked, not locked, audit); the guard refuses a bound user's write to each covered table and lets the owner through; tenant isolation of versions and locks; `policy_setting_version_on`.
- Go integration: the list's visibility and `canEdit`/`canLock` per role; history; lock and unlock (403, 409, 422, audit); each retrofitted write answers 409 `setting_locked` while locked and works after unlocking; a grace change keeps a past day's late mark.
- Web: the page (Vitest RED first), lock and unlock dialogs, history, the lock notice on an owning screen; mock e2e with axe; a real-API journey (an org admin locks attendance with a reason; the attendance manager sees it read-only and the API refuses; unlock; the change applies).

**Depends on:** the stores (built). **Size:** L (API and screens, one or two commits).

### IMP-153: BR-INT-001 follow-up (item 20; ADM-001, ADM-002), spec

**Goal.** The Integrations page and records stop saying BR-INT-001 is open.
- **Contract:** the `IntegrationReason` enum gains `not_in_first_release`.
- **Catalogue (`activity/integrations.go`):** eSSL biometric devices, the HDFC (bank-specific) salary file, and Microsoft Teams and Slack become `not_available`/`not_in_first_release` with the source "Owner decision 2026-12-16 (item 20)". TRACES stays `not_available` with its existing reason and source (no statutory file purpose; Form 16 Part A comes from TRACES, item 25). Microsoft 365 sign-in stays deferred (AUTH-015) and Jira not planned (TIME-002). Email over SMTP is decided, but its status stays truthful: never "Connected"; `available`/`console_demo` or `not_configured`/`operator_setup` until IMP-172 configures SMTP. The bank advice card names the decision ("Generic bank advice CSV, owner decision 2026-12-16 (item 20)").
- **Screen:** the cards read "Not in the first release" with the source; no card reads "Waiting for the owner's decision".
- **Records:** ADM-001 and ADM-002 rows, BR-INT-001's provisional-defaults row, KL updates.
- **Tests (RED first):** the Go catalogue test and the Vitest page test expect the new reason and source and no `blocked` reason for these cards; mock e2e and the real-API journey read the new text.
- **Settings:** none; the catalogue is a fixed list in code, not a policy value.

### IMP-154 and IMP-155: Leave policy (items 4, 5, 21, 30; F1 to F3; BR-LVE-001, BR-LVE-002, BR-EXT-001; LVE-002 to LVE-004, HR-012, ATT-007), spec

- **Database:** `leave_types` gains `accrual` (`monthly`, `yearly_upfront`, `none`), `accrual_per_month`, `carry_forward_cap` (null = none), `lapse_at_year_end`, `encash_on_exit`, `kind` (`regular`, `maternity`, `paternity`, `bereavement`, `miscarriage`, `unpaid`) and per-kind rules (F3, every statutory maternity item): maternity 26 weeks, 12 weeks where there are two or more surviving children (not "from the third child"), 12 weeks for adopting or commissioning mothers, the 80-day eligibility check (days worked in the 12 months before the expected delivery); miscarriage 6 weeks; tubectomy 2 weeks; pregnancy illness up to 1 month; the medical bonus as a payroll earning (Rs 3,500 or the notified amount, IMP-162); the nursing-break note and the maternity benefits notice among the onboarding documents; the creche is noted, not built; paternity 5 working days; bereavement 3 days; all on top of EL and sick. A setting **"Leave law: Karnataka Shops Act / OSH Code"** (F1; default Karnataka Shops Act; flagged for the CA or legal adviser) chooses the rule set below. `leave_refusals` tracks EL days applied for and refused (F2). A `leave_year_closings` table records each year-end with who and when: the carry-forward cap is 45 under the Shops Act and 30 under OSH; refused days carry over beyond the cap; days above the cap lapse only under the Shops Act and are encashed under OSH (and, under OSH, year-end encashment on the employee's demand); a closed leave year locks the area's values for it. Work from home is a request type (`work_from_home_requests`: dates, reason, the manager's decision), a WFH day counts as present, with an optional monthly cap (none by default).
- **Defaults (area `leave_policy`):** EL 18 a year accrued 1.5 a month, carry-forward cap 45 (30 under OSH), encashed on exit at the higher of gross/26 and the statutory daily average of the previous month's earnings (F2, used by the settlement); sick leave paid out when someone is discharged while on sick leave (F2); sick/casual 12 a year credited in January, no carry-forward; unpaid unlimited; leave year January to December; balances never below zero (beyond the balance, leave is unpaid: the request is refused with the unpaid type offered). Each with its source; the maternity and other statutory values tagged provisional.
- **Karnataka check:** the research file and F1 to F3 settle the values above; any value the company later sets below a minimum of the chosen leave law is shown on the settings screen as "Below the minimum (source)", never refused silently or raised.
- **API:** `GET/PUT /leave/policy` (If-Match), the leave type fields on the existing type operations, `POST /leave/year-closings` (preview and confirm), `GET/POST /me/work-from-home`, WFH decisions through the approvals inbox.
- **Settings screen:** Leave › Policy (`leave.manage`): accrual, carry-forward, special leave quantities, WFH cap.
- **Lock:** the org admin lock; a closed leave year (and an approved payroll month for unpaid leave) dates changes forward.
- **Tests:** monthly accrual by month and joining date; January credit; year-end carry-forward and lapse under each leave law (45 and lapse; 30 and encash; refused days beyond the cap); the encashment rate (both bases); sick leave paid on discharge; the 80-day maternity check, tubectomy and pregnancy-illness leave; no negative balance; each special leave's quantity and its third-child and adoption variants; WFH counted as present and capped when a cap is set; changing a value changes the next accrual only; a locked area refused.

### IMP-156 and IMP-157: Attendance half day and "Absent?" flags (items 2, 3; BR-ATT-001; ATT-004), spec

- **Database:** `attendance_settings` gains `half_day_minutes` (270) and `absent_flag_enabled` (on); `attendance_flags` (employee, day, kind `half_day` or `absent`, status `open`, `confirmed_lop`, `dismissed`, who decided, reason). Flags are computed for working days of the shift that are not holidays, leave or WFH: under the threshold worked gives `half_day`; no punches and no leave gives `absent`. Never automatic: only HR's confirmation turns a flag into loss of pay (read by payroll as unpaid days, like unpaid leave, IMP-095).
- **API:** `GET /attendance/flags` (HR queue, filters), `POST /attendance/flags/{id}/decision` (`confirm_lop` or `dismiss`, reason); the day facts gain the flag.
- **Settings screen:** Attendance › Shifts & rules: "Half day · under 4 h 30 m worked, flagged for HR" and "Absent? · flagged for HR to confirm" become editable (`attendance.manage`); the working week and shift times stay on the shift.
- **Lock:** area `attendance`; an approved payroll month dates threshold changes forward and freezes that month's flags.
- **Tests:** at exactly 4 h 30 m (not flagged) and a minute under; holiday, weekly off, leave and WFH never flagged; confirmation feeds loss of pay and dismissal does not; a flag in an approved month cannot be decided; threshold change and lock.

### IMP-158 and IMP-159: Approval reminders, escalation and delegation (item 14; BR-APR-001; APR-003 to APR-005), spec

- **Database:** area `approvals` with `reminder_working_days` (2) and `escalation_working_days` (5); `approval_delegations` (from user, to user, from date, to date, reason; no self, no overlap, the delegate must hold `approvals.decide`); `approval_step_events` (reminded, escalated). Bank and PAN change requests stay with HR: never delegated or escalated outside the bank permission holders.
- **Worker:** a job in the API's background loop (with the mailer loop, IMP-172) checks pending steps each hour: a reminder notification to the approver after 2 working days (company working week and holidays), and escalation to an all-branch HR holder (`leave.manage` or the module's manage code) after 5, keeping the original approver able to decide. Idempotent per step.
- **API:** `GET/POST /me/approval-delegations`, `DELETE /me/approval-delegations/{id}` (before it starts); the inbox shows delegated items and an "Overdue" badge; `GET/PUT /approval-settings`.
- **Settings screen:** Admin › Approvals (org admin or HR): the two day counts.
- **Lock:** org admin lock; not period-based.
- **Tests:** working-day counting across a weekend and holiday; one reminder and one escalation per step; a delegate decides within the range only; bank/PAN never delegated; a changed day count used by the next run of the job; lock.

### IMP-160 and IMP-161: Timesheet deadline and rules (item 15; BR-TIM-001; TIME-006, TIME-007), spec

- **Database:** area `timesheets`: submit by Monday 12:00 for the past week; reminders Friday 16:00 and Monday 10:00; late weeks flagged, not blocked; a note required for a day over 9 h; `done_percent_enabled` (off by default). `timesheet_weeks` gains `late` and `reopened_at/by/reason`; entries gain an optional `note` and `done_percent`.
- **API:** submit refuses a day over the threshold without a note (422); `POST /timesheets/weeks/{id}/reopen` (the approver of the week, with a reason) returns an approved week to draft for correction, audited; reminders through the worker; `GET/PUT /timesheet-settings`.
- **Settings screen:** Timesheets › Settings (a new `timesheets.settings.manage` code, or org admin).
- **Lock:** org admin lock; an approved week keeps the rules it was approved under (its version), and changes apply to weeks starting after the change.
- **Tests:** the deadline in the company's time zone (11:59 on time, 12:01 late); the 9 h note; reopen permission and reason; Done % hidden until enabled; reminders once each; setting change and lock.

### IMP-162 and IMP-163: Pay cycle and salary structure template (items 7, 8; BR-PAY-002, BR-PAY-003), spec

- **Database:** `payroll_settings` gains `pay_date_rule` (`last_working_day`, or a fixed day), `input_cutoff_day` (25) and `rounding` (`nearest_rupee` per component); `salary_structure_templates` (Basic 50% of monthly gross, HRA 40% of Basic, or 50% when the company marks its city a metro, Special allowance the balance; employer PF and gratuity inside CTC). HRA metro status for Bengaluru is a setting tagged "verify under the new tax rules" (item 7). The EPF wage ceiling is a dated statutory setting (F4, verified; built in IMP-187/188). The maternity medical bonus (F3) is an earning component with its amount as a setting.
- **API:** the run's pay date from the rule (last working day by the company calendar); inputs (salary revisions, unpaid leave, claims, loans) dated after the cutoff go to the next month, flagged on the run; `POST /salary-structures/from-template` builds a structure from gross; `GET/PUT /payroll/settings` carries the new fields.
- **Settings screen:** Payroll › Settings (`payroll.settings.manage`): pay date rule, cutoff, rounding, template percentages, metro switch.
- **Lock:** area `payroll`, statutory tag; an approved run dates changes from the next month.
- **Tests:** last working day across weekends and holidays; cutoff on the 25th and the 26th; rounding each component; template splits (50%, 40%/50%, balance never negative); changing a percentage affects new structures only; lock.

### IMP-164 and IMP-165: Loans (item 12; BR-LOAN-001), spec

- **Database:** area `loans`: `personal_loans_enabled` (off), the salary advance limits (one month's net, interest-free, 2 to 6 months) and the personal loan values kept from IMP-108 (used only when switched on).
- **API:** requesting a personal loan while it is off is 409 `product_off`; the products list says which are offered; `GET/PUT /loan-settings`.
- **Settings screen:** Payroll › Settings › Loans and advances (`payroll.settings.manage`).
- **Lock:** org admin lock; changes apply to new requests only.
- **Tests:** off refuses a request and hides the product; on offers it; existing loans unaffected by a switch; limits changed and used; lock.

### IMP-166 and IMP-167: Claims (item 13; BR-CLM-001), spec

- **Database:** area `claims`: the default types (Travel, Local conveyance, Food/meals, Internet/phone, Client entertainment, Other business expense) offered as "Add suggested types"; `bill_threshold` (₹500): a bill upload (files purpose `claim_bill`) is required above it; tax-free benefit types off until the CA sets them (`benefit_types_enabled`, off); every claim goes to the manager, then payroll; paid with the next salary.
- **API:** claim create refuses a claim above the threshold without an uploaded bill (422); benefit types refused while off; `GET/PUT /claim-settings`.
- **Settings screen:** Payroll › Settings › Reimbursements (`payroll.settings.manage`).
- **Lock:** org admin lock; an approved payroll run dates changes forward.
- **Tests:** at ₹500 (no bill needed) and ₹500.01; upload scanned and owned by the claimant; manager then payroll; benefit types off; threshold change; lock.

### IMP-168 and IMP-169: Accessories stock (item 16; AST-007, AST-005), spec

- **Database:** `accessory_items` (name, category such as mouse, headset, charger; quantity in stock), `accessory_assignments` (item, employee, quantity, issued and returned dates and by); loss or damage recorded on an asset or assignment with notes, never a deduction (AST-005). Consumables are not tracked.
- **API:** CRUD for items (`assets.manage`), issue and return, stock levels; the employee sees what they hold.
- **Settings screen:** Assets › Accessories (the categories list, editable).
- **Lock:** area `assets` (categories); not period-based.
- **Tests:** stock never below zero under concurrent issues; return restores stock; loss recorded with a note and no payroll effect; tenant isolation; lock.

### IMP-170 and IMP-171: Aadhaar last 4 digits (F6, supersedes item 19; BR-DATA-002), spec

- **Database:** `employee_tax_ids` (00039) or a sibling table gains only `aadhaar_last4` (4 digits), `aadhaar_consent_at`, the consent's notice version and who recorded it. The full number is never stored, sent or logged; no Aadhaar Data Vault. The card itself, if HR needs it, is a restricted employee document (a document type readable only by HR with the employee records permission, never by managers).
- **Consent and notice:** before entry, the purpose notice (why the company asks, what it keeps: the last 4 digits and optionally the card; how long: until exit + 1 year, F7) is shown and the employee's or HR's recorded consent is required; the notice text is a setting with its version.
- **API:** set by HR or by the employee on their own profile with consent; shown as "XXXX XXXX 1234"; never in exports, notifications or search. UAN carries PF linking.
- **Deletion:** the last 4 digits and the card are deleted at exit + 1 year by the retention job (IMP-185).
- **Tests:** only 4 digits accepted (a 12-digit input is refused, never truncated); consent required and recorded; masked everywhere; the card readable only by HR; another company cannot read it; deleted at exit + 1 year.
### IMP-172 and IMP-173: SMTP email sender and the mailer loop (item 20; KL-28, KL-108), spec

- **Code:** a standard-library SMTP adapter (`providers/email/smtp`: STARTTLS or TLS required, auth, timeouts), passing the existing email provider contract suite against a local test SMTP server; the mailer loop (`mailer.Run`) started by the API process when configured (`ACUBE_SMTP_HOST`, `_PORT`, `_USERNAME`, `_PASSWORD`, `_FROM`, set at deploy time, never committed).
- **Integrations card:** "Email (SMTP)": `available`/`smtp_configured` only after a successful test send; otherwise as today. Scheduled report emails (IMP-180) and approval reminders use it.
- **Settings:** the sender name and reply-to on Admin › Integrations (org admin); credentials stay in the deployment's secrets.
- **Tests:** the contract suite, TLS required, retry and lease, no secret in logs, the card's status.

### IMP-172 and IMP-173: as built (2026-12-17)

- **Two switches.** The deployment: `ACUBE_EMAIL_PROVIDER=smtp` with `ACUBE_SMTP_HOST`, `_PORT` (587, STARTTLS; 465 is implicit TLS), `_TLS` (`starttls` or `tls` only; no plain mode), `_USERNAME`/`_PASSWORD` (together), `_FROM`, `_FROM_NAME`, `_FROM_DOMAINS` (default the sender's domain), `_MAX_PER_MINUTE` (1 to 6000, default 60), `_ROOT_CA_FILE`, plus `ACUBE_DB_MAILER_URL` (role acube_mailer) and `ACUBE_MAILER_PRIVATE_KEY_FILE` (unprotected key; a passphrase is refused). Unset, nothing starts and nothing is sent; any SMTP value without the provider is refused. The company: `email_sender_settings.sending_enabled`, **off by default**, area `email` of IMP-152 (versioned, audited `email.sending_updated` with the field names only, lockable by an org admin).
- **What the company switch governs (recorded default, owner directive 2026-12-13).** Notification emails only, mandatory ones too: off means off (`app.notify` suppresses with `sending_off`; the claim suppresses rows already queued; the mailer dead-letters one it meets). Account emails (invitations, first-admin notices, confirmations, password resets) go whenever the deployment has SMTP, because without them nobody can sign in.
- **Turning on** needs SMTP set up (409 `email_not_configured`) and a test email the server in use accepted (409 `email_not_verified`). `POST /email-sending/test` queues one encrypted `email_test` outbox row to the caller's own sign-in email and records the server (host:port only) in `email_test_sends`; the mailer's acceptance marks it accepted; 5 an hour per user (`email-test-per-user`); audited `email.test_requested`. A new server needs a new test.
- **Sender.** From name (blank: the company's name), From address (used only at an operator-listed domain; otherwise the deployment's sender; the envelope sender is always the deployment's), Reply-To. Checked in the API, the database and the adapter; any header with CR, LF or NUL is refused.
- **"Which notification types email"** stays on Notifications (category switches) and Email templates (per type); the templates now version and lock with the notifications area (`app.policy_setting_snapshot` orders a table without `id` by its primary key; tables with `id` read as before).
- **Adapter** (`providers/email/smtp`, standard library): TLS 1.2+, certificate verified, STARTTLS required when offered as the mode (a server without it is refused, never downgraded), AUTH PLAIN only over TLS, 30 s timeouts with context cancel, quoted-printable UTF-8 text only (no HTML, no attachment), `Message-ID` from the outbox ID (idempotent per notification), `Auto-Submitted: auto-generated`. Errors carry a stage and code (`rcpt_550`), never the server's text or a secret; 5xx at RCPT or DATA is permanent, the rest transient. Payslip emails say only that the payslip is ready (owner item 27): no amount, no attachment.
- **Mailer** (`mailer.Run` in the API process): `app.mailer_mark_failed` waits 1, 5, 30, 120 minutes, dead-letters a permanent failure or the fifth attempt (delivery `failed` with the code); `app.mailer_sender_of` gives the company's sender under the lease only; sends spaced by the per-minute rate; stopped before the pools close. **One mailer per deployment** (Codex finding, Medium): only the replica holding a PostgreSQL session advisory lock (`hashtextextended('acube-mailer', 0)`, on one dedicated acube_mailer connection) works the outbox (`mailer.RunExclusive`), so the per-minute rate is the deployment's, not each replica's; the holder checks the lock right before each send (Codex re-review, Medium) and every 5 seconds, and stops when its session has ended, so at most the one send already in flight can overlap with the next holder's (and the outbox ID as Message-ID keeps a repeat the same message).
- **Card:** with SMTP, `awaiting_test` (Not tested yet), `company_off` (Turned off), `smtp_configured` (On · SMTP); without, as before. `suppressedBy.sendingOff` counts.
- **Deviations from the spec:** the screen is its own tab, Admin › Integrations › Email sending, not fields on the cards page. The real-API journey runs without SMTP (the browser-test server sends nothing); the SMTP journey runs in Go against an in-process sink (KL-148). Reminder types stay in-app (KL-148). Scheduled report emails are IMP-180.

### IMP-174 and IMP-175: Company legal details (item 28; BR-ORG-002; ORG-002), spec

- **Database:** `organization_legal_details`: legal name, registered address, PAN, TAN, EPF establishment code, ESI code, Karnataka PT registration; format checks only; area `legal_details`.
- **API:** `GET/PUT /organization/legal-details` (org admin, If-Match); payslips, letters and the statutory outputs read it and print "Not set" when empty.
- **Settings screen:** Admin › Settings › Organisation (org admin).
- **Lock:** org admin lock; an approved run's payslips keep the version they were issued under.
- **Tests:** formats; "Not set" on a payslip; change and lock; demo seed with fictional values.

### IMP-174 and IMP-175: as built (2026-12-17)

- **Fields.** `organization_legal_details` (one row per company, made with the company; migration 00083): registered name (up to 300 characters), registered address (up to 1000, lines kept), PAN, TAN, GSTIN, EPF establishment code, ESI employer code, PT, LWF and Shops Act registrations, the authorised signatory's name and designation (up to 120 each). Every field is null until entered and can be cleared. Beyond the spec's list, GSTIN, LWF, Shops Act and the signatory follow the task brief of item 28.
- **Formats only (BR-ORG-002, KL-149).** The database checks the shapes; the API first normalises (trims; identifiers upper-cased with spaces, `/` and `-` dropped; registrations upper-cased with spaces dropped; CRLF to LF) and refuses with 422 naming the field, so a refusal never reaches the database as a 500. PAN `AAAAA9999A`, TAN `AAAA99999A`, GSTIN two digits, a PAN, an entity character 1-9 or A-Z, `Z` and a check character (not computed), EPF 5 letters and 10 digits, ESI 17 digits, registrations 3 to 30 of A-Z, 0-9, `/`, `-`. The EPF, ESI and registration shapes are provisional defaults.
- **Who.** Read: `organization.settings.view` or `.manage`; change: `organization.settings.manage` for all branches (RLS and column grants; a branch-scoped manager changes nothing). `GET/PUT /organization/legal-details` (If-Match on `updated_at`; an unchanged save records nothing). Audited `organization.legal_details_updated` with the changed field names and the version only, never the values.
- **Versions and lock.** Area `legal_details` of IMP-152: each change is a version by the admin, from the company's today; an org admin locks it (409 `setting_locked`).
- **As of approval.** A run's approval records the legal_details version it saw (`payroll_runs.legal_details_version`, set by a database trigger only; a Codex fix): the latest version committed when the approving statement ran, so a change committed after it never counts, however the transactions interleave. A payslip (screen `Payslip.issuer` and PDF "Employer details") prints that version (`app.legal_details_for_run`); a run approved before 00083 reads the version as of its approval time; a run reopened and approved again records the version at the new approval. `app.legal_details_at(moment)` gives the bound company's details at a moment or now; exit letters read the details in force when generated (KL-150).
- **What prints.** Payslip: registered name, office, PAN, TAN, GSTIN, EPF, ESI, PT, LWF and Shops Act registrations (no signatory: a payslip is computer-generated and unsigned). Letters: the registered name and office under the trading name, "For <registered name>", the signatory's name and role, and the registrations at the foot of the page. Each field not entered prints "Not set". Long values wrap (`pdf.Doc.Wrap`, a long word is broken, never lost); on the payslip each value wraps to the room its label leaves; a letter that would reach the registrations at the foot continues on a new page, and every page carries them.
- **Demo.** Tenant A's details are fictional (`Acubetech Solutions Private Limited (demo)`, PAN `ABCDE1234F`, and so on), set before the demo payroll so its payslips show them; LWF and Shops Act are left "Not set". The browser-test server has a `legal@` user per company.
- **Screen.** Admin › Settings › Organisation (the Settings tabs gain Organisation): four groups (Legal details, Tax registrations, Statutory registrations, Signing) with format hints, the source and version in force, the lock note, read-only for viewers and branch-scoped managers. The design's Settings "Company profile" is the composition source; its logo, colours and formats are not built.
- **Codex review** (`codex exec -s read-only`): no High. Medium: payslips and letters printed only part of the details; fixed (payslips print every registration; letters carry them at the foot; the signatory stays off payslips, see above). Medium: a change begun before an approval but committed after it could count as in force at the approval (versions are stamped at transaction start); first fixed by stamping versions at commit, which the targeted re-review found still left a window between the stamp and the commit (Medium); replaced by recording the version on the run at approval (`TestPayslipLegalDetails` holds a change open across December's approval; db test 107 section 7). Low: long names and signatories could run off the PDF page; fixed with `pdf.Doc.Wrap` (`TestWrap`, red first). The re-review also found (Medium) that a long letter's body could run into the foot, fixed by continuing on a new page, and (Low) that a payslip label and a long value could collide, fixed by wrapping each value to the room its label leaves.

### IMP-176 and IMP-177: Policies page (item 27; PORT-004), spec

- **Database:** `policy_documents` (title, category such as handbook), `policy_document_versions` (a file of purpose `policy`, version, effective date, who published), `policy_acknowledgements` (employee, version, at).
- **API:** HR publishes a new version (a new `policies.manage` code); employees list and download them and acknowledge each new version; HR sees who has not acknowledged.
- **Payslips:** stay unpassworded and are never emailed as attachments; the email says only that the payslip is ready.
- **Settings:** whether acknowledgement is required per document (HR).
- **Tests:** a new version asks everyone again; acknowledgement is per version and once; files scanned; tenant isolation.

### IMP-176 and IMP-177: as built (2026-12-17)

- **Tables** (migration 00084). `policy_documents`: title (1 to 150 characters, unique in the company whatever the case), category (handbook, policy, guideline, other), description (up to 500), acknowledgement required, archived; never deleted. `policy_document_versions`: the document, version number (the next one, numbered under a per-document lock), a file of purpose `policy_document` (the spec's `policy`; named after the existing purposes), effective date, summary of changes (up to 500), publisher and time; append-only. `policy_acknowledgements`: one per employee and version, append-only. `policy_reminders`: who reminded whom (a count) and when. `policy_settings`: the acknowledgement default for new documents.
- **Who.** New code `policies.manage` (tenant, admin-assignable, not sensitive: documents are company-wide; hr uses it, org admin assigns it). Every write and HR read needs it for all branches (RLS restrictive policies, the guards and `module.NeedAllBranches`); a branch-limited holder sees nothing of HR's. Any bound user of the company reads the documents and versions; an employee writes only their own acknowledgement, and only of the latest version of a document that asks for one and is not archived (the guard; 409 `version_superseded` and `acknowledgement_not_required` from the API). `app.policy_acknowledgement_status(document)` (definer, all-branch `policies.manage` only) lists the audience with each person's acknowledgement of the latest version and the last version they acknowledged.
- **Audience** (a project default, recorded here): employees not onboarding or exited with an active account. Joiners are asked once they join; leavers drop out. The current version is the highest number; the effective date is shown, not enforced.
- **Files.** Purpose `policy_document`: PDF only, up to 10 MB, one file per version, uploaded only by an all-branch `policies.manage` holder, through the shared upload, type check and malware scan (an infected or unscanned file is never published: the guard needs a ready file uploaded by the publisher, used once). `bound_user_reads_file` gains the purpose: the company reads a published version's file while its document is not archived; the policies managers read every one.
- **API.** `GET /policies` (the caller's documents, those waiting first, with `pending`), `POST /policies/{id}/acknowledge` (`versionId`; once, a repeat answers 200 with nothing recorded twice); `GET/POST /hr/policies` (Idempotency-Key), `GET/PUT /hr/policies/{id}` (If-Match; title, category, description, acknowledgement, archived), `POST /hr/policies/{id}/versions` (Idempotency-Key; the effective date within a year of the company's today either way), `POST /hr/policies/{id}/remind`; `GET/PUT /policy-document-settings` (If-Match). Audited: `policy.created`, `.updated`, `.version_published`, `.acknowledged`, `.reminded`, `.settings_updated`.
- **Notifications.** `policy.published` (to the audience except the publisher, unless HR unticks it) and `policy.reminder` (to those who have not acknowledged), both in-app only (`email = false`), category announcements, link `/policies`. Nothing about policies is ever emailed, whatever the mailer's settings (KL-152). Reminders: once a day per document (409 `reminded_recently`), a project default.
- **Settings and lock.** Area `policies` of IMP-152 (owner `policies.manage`, screen `/hr/policies`; lock tables `policy_settings` and `policy_documents`): the default and each document's settings are versioned with the area, and an org admin's lock stops HR creating or changing documents and the default (409 `setting_locked`). A lock does not stop publishing a new version of an existing document (versions are the content, not a setting; KL-151).
- **Payslips** (the spec's line, item 27): already true and unchanged. Payslips are not passworded, and the mailer has no attachment support; `payroll.payslip_ready` says only that the payslip is ready.
- **Screens.** My records › Policies (`/policies`, everyone): each document's card with the version, effective date, what changed, Open PDF (a short-lived download link, web links only), and for a version waiting the Handbook.dc.html banner "Please acknowledge version N" with the checkbox "I have read and understood version N of <title>." and Acknowledge, then "You acknowledged version N on <date>." Organisation › Policies (`/hr/policies`, all-branch `policies.manage`): the documents with "X of Y acknowledged", Add document, and a document's detail with Publish new version (PDF, effective date, what changed, "Tell employees in the app"), Open PDF, Edit (including Archived), "People who haven't acknowledged (N)" with Show everyone and "Remind N waiting", and the Versions list; the Policies settings card (Provisional, its source and the lock note). The design's tabs (Read, Acknowledgements, Versions) are one page with sections; its "Due by" dates are not built (KL-151). The nav label is "Policies" (the design says "Employee handbook"; the page holds the handbook and other policies).
- **Not built:** due dates and overdue escalation, per-branch or per-department audiences, a document's text in the app (the PDF is the document), quizzes or e-signatures (KL-151).
- **Codex review** (`codex exec -s read-only`): no High. Medium: an archived document and its versions were hidden by the API and the file check but still readable by a direct query as any user of the company; fixed with restrictive SELECT policies (a document in use, or all-branch `policies.manage`; a version only when its document is readable), db test 108 section 8 red first. Low: `If-Match` accepted a weak tag; fixed (a strong tag only, 412 otherwise), integration test red first. Nothing else found in authorization, isolation, files, acknowledgements, reminders, the lock, audit, notifications, the Down migration or the screens.

### IMP-178 and IMP-179: Statutory outputs (item 25; PAY-009), spec

- **Outputs**, each from an approved run and marked "Verify before filing", with its format source:
  - the EPF ECR text file in the EPFO format, with NCP days as half days rounded up to whole days and amounts exact (F5; the rounding a setting);
  - the ESI and Karnataka PT monthly registers (CSV);
  - a "Form 130 Part B/C draft" (Income-tax Rules 2026 rule 215; F5, in place of Form 16 Part B) per employee per tax year, marked "Draft", for the CA to reconcile with the version from the portal;
  - Form 24Q is prepared in the CA's utility, not here.
- **API:** `POST /payroll/runs/{id}/ecr`, `/esi-register`, `/pt-register`; `POST /payroll/form130-draft/{taxYear}` (payroll); audited; legal details from IMP-174 printed or "Not set".
- **Settings:** the establishment codes come from IMP-174; format versions are settings with their source (EPFO's published format), tagged provisional.
- **Lock:** outputs of an approved run use that run's values.
- **Tests:** golden files from fictional runs; the PF wage cap from the dated ceiling setting (F4); NCP half days rounded up; ESI coverage at ₹21,000; PT ₹200 and ₹300 in February; "Verify before filing" on every output.


### IMP-178 and IMP-179: as built (2026-12-17)

- **Tables** (migration 00085). `statutory_output_settings` (one row per company, added for every company and each new one): `ecr_ncp_rounding` (`up`, the owner's F5 default, or `down`) and the three format versions (`epfo_ecr_2_0`, `esic_monthly_v1`, `ka_pt_monthly_v1`; one value each for now). It is area `statutory_outputs` of IMP-152 (owner `payroll.settings.manage`, screen `/payroll/settings/statutory-outputs`): versioned at commit, audited, and an org admin's lock stops changes (409 `setting_locked`). `employee_statutory_numbers`: the UAN (12 digits) and ESI insurance number (10 digits), each unique in the company, read and written in branch scope with the bank-detail permissions (`employees.bank.view` / `employees.bank.manage`), never printed in the audit (KL-158); `app.payroll_employee_statutory_numbers` (definer) lets all-branch run managers read them for the outputs.
- **Lock** (the spec's "an approved run's outputs use that run's values"). The figures are the run's lines, never recomputed. `payroll_runs.statutory_outputs_version` records the settings version in force when the run is approved (a BEFORE trigger, like `legal_details_version` of IMP-174); `app.statutory_output_settings_for_run` returns that version's values, or for a run approved before 00085 the version in force at its approval. A later change of the rounding applies only to runs approved after it. The legal details printed are those of the run's approval (IMP-174's `ForRun`).
- **API.** `POST /payroll/runs/{id}/ecr`, `/esi-register`, `/pt-register` and `POST /payroll/form130-draft/{taxYear}` (`employeeId`): all-branch `payroll.runs.manage` (a project default: these files hold everyone's pay and identifiers), an approved or paid run only (409 `not_approved`), 404 for another company's run. Each answers JSON with the file (`content` base64, name, media type), the notice, the format (key, name, source, tag, `provisional`, unverified items), the issuer (legal details or null, printed "Not set"), the settings version, rows, totals and warnings. Audited: `payroll_run.ecr_exported`, `.esi_register_exported`, `.pt_register_exported`, `payroll.tax_certificate_draft_exported` (period, rows, format, settings version; no pay, names or numbers). `GET/PUT /payroll/statutory-output-settings` (run readers read; If-Match; `payroll.statutory_output_settings_updated`); `GET/PUT /employees/{id}/statutory-numbers` (If-Match not used: the numbers are a single row, a no-op when unchanged; 409 `number_in_use`; `employee.statutory_numbers_set`).
- **ECR** (`filings.ECR`): one line per PF member with a UAN, `#~#` separated, no header, amounts in whole rupees from the run (gross, EPF wages, EPS wages, EDLI wages, EE share, EPS, ER share), NCP days from the run's loss-of-pay days, half days rounded as the setting says, the month's days when nothing was earned; refunds 0. The EPF wage cap is whatever the run applied from the dated ceiling (F4: ₹15,000 in August 2026, ₹25,000 from 17 Sep 2026). A member without a UAN is left out with a warning (`uan_missing`). One file per run (KL-154).
- **ESI register** (CSV): people with a contribution, and (after the Codex review) everyone with an ESI number recorded but no contribution, as a zero row with the reason code left blank and a warning (`esi_reason_needed`), except 2 and the last working day for someone who left in the month (KL-155). Coverage at ₹21,000 is the run's (KL-101). **PT register** (CSV): everyone paid in the run (a line without salary is not), PAN masked, the state from payroll settings, the statement's totals by amount and the due date (the 20th of the next month, Karnataka s.6A); February's ₹300 is the run's.
- **Form 130 Part B/C draft** (PDF, `filings.ComputeForm130`): the tax year's approved and paid runs for the employee, by quarter; Part C recomputed with today's rules on the regime and declaration in force at March of the year (the latest submission), the HRA exemption from the HRA and basic actually paid, previous-employer income and TDS from the declaration; marked "DRAFT - Verify before filing" on every page and named `..._DRAFT_..._VERIFY-BEFORE-FILING.pdf`; 409 `no_pay` when nothing was paid in the year. It is never the certificate (KL-156).
- **Every output** carries "Verify before filing" in the file itself, in its name and in the answer; formats are tagged provisional with their sources and what is unverified (PAYROLL_STATUTORY_SOURCES.md section 10; KL-153). No compliance is claimed.
- **Screens.** Payroll › Statutory filings (`/payroll/statutory`, all-branch `payroll.runs.manage`; nav item with the FileCheck icon): the "Verify before filing" note, approved and paid runs with ECR, ESI register and PT register buttons, the last file's name, format, source, Provisional mark and warnings, and the Form 130 Part B/C draft (tax year, employee from the year to date). Payroll › Settings › Statutory outputs: the NCP rounding, the formats with source and Provisional, Save with If-Match, the lock note. Employee › Bank & IDs: UAN and ESI number with "Edit UAN and ESI number". The design's filing tracker (Statutory.dc.html) is not built (KL-157).
- **Agent defaults** (recorded, not owner decisions): all-branch only for exports; one file per run; NCP days count loss of pay only; base64 JSON answers (so the problem answers and audit work as everywhere else); the settings version recorded on the run by trigger, not by time; the Form 130 draft uses the latest approved run's legal details and PAN; the mock API answers GET only, so the mock e2e covers layout and access, the real-API spec the downloads.
- **Codex review** (`codex exec -s read-only`): no High. Medium: the ECR left out lines without salary, so a registered PF member paid nothing this month never got the month's NCP days; fixed: such lines are loaded, are PF members when PF applies in the run and a UAN is recorded, and are not in the PT register (unit tests red first; the integration assertion was added with the fix). Medium: the ESI register dropped registered insured persons with no contribution; fixed as above (unit test red first). Nothing else found in tenancy, permissions, approval checks, the settings version, audit details, the Form 130 bounds and computation, CSV escaping, downloads or the migration's grants and Down section.
- **Also found while reviewing:** the Form 130 draft's basic for the HRA exemption summed every wages-class earning, so an HRA component classed as wages would have counted as basic; aligned with the payroll engine (basic excludes the HRA code). `TestForm130DraftOldRegime` covers the old-regime draft (regime, masked PAN, previous-employer income and TDS, HRA exempt ₹20,000), but its fixture's HRA is not wages-class, so it passes with or without that change (checked): the change itself is not proven by a test.

### IMP-180 and IMP-181: Saved reports (item 23; RPT-002), spec

- **Database:** `saved_reports` (owner, report key, filters, name, shared with roles), `report_schedules` (cadence, recipients from the company, last sent), sent only once SMTP is configured (IMP-172).
- **API:** save, list, run, delete; schedule (the email carries a link, never the data).
- **Settings:** none beyond the schedule; reports keep their module permissions at run time.
- **Tests:** a saved report re-checks the viewer's permission; schedules wait for SMTP; tenant isolation.

### IMP-180 and IMP-181: as built (2026-12-17)

- **Tables** (migration 00086). `saved_reports`: owner (the database sets it to whoever saves), report key (one of the five reports of IMP-070, fixed once saved), name (unique per owner whatever the case, no control characters), period (`this_month`, `last_month`, `this_quarter`, `last_quarter`, `this_financial_year`, `last_financial_year` or `fixed_dates` with a from and to date at most 366 days apart), branch and department filters, a version the guard counts on every update. `saved_report_shares`: the roles it is shared with. `report_schedules` (one per saved report): weekly on a weekday, or monthly or quarterly on a day 1 to 28, at a time in the company's time zone; `next_run_on` is the database's (`app.report_schedule_next`, from the company's today or the day after the last send, so a schedule changed on a day it already went is never sent twice that day). `report_schedule_recipients`: users of the company who can open the saved report, checked by a guard when added (a user of another company or without access is refused, 23514) and again at each send. All four have the tenant policy plus RESTRICTIVE policies: the definition, its shares and its schedule are read by the owner and by holders of a shared role, each holding `reports.view`; only the owner writes; the recipients are the owner's to read.
- **No figures are saved.** Running a saved report (`GET /reports/saved/{id}/run`) runs the report again under the viewer's own binding, so the report's module codes, the branch scope of their `reports.view` grant and the module tables' policies apply to them; sharing never widens what a viewer sees (a viewer without the report's module gets 403 on the run while still seeing the definition).
- **API** (`reports.view`): `GET/POST /reports/saved` (the list carries the roles that may be shared with and `emailReady`), `GET/PUT/DELETE /reports/saved/{id}` (PUT with If-Match on the version; 409 `name_taken`), `GET .../run`, `POST .../export` (CSV built on the server from the same run, a formula guard on text, audited `report.saved_exported` with the report, period and row count only), `GET .../audience` (who may be chosen as recipients: the owner only), `PUT/DELETE .../schedule`. 404 for a saved report the caller may not open (another company's included), 403 for owner actions by a viewer who is not the owner. Audited: `report.saved_created`, `.saved_updated`, `.saved_deleted`, `.saved_exported`, `.schedule_set`, `.schedule_removed` (the application's) and `report.schedule_sent` (the database's, written by the job with the due day and the recipient count).
- **Schedules wait for email (IMP-172).** `app.report_email_ready` is the company's sending switch plus an active mailer key. The worker's job (`jobs.ReportSchedules`, every 15 minutes, `app.report_schedules_run`, acube_worker only) counts due schedules of companies that do not send email as waiting and leaves them due; for the others it tells each recipient who can still open the report, once per due day (dedupe key), with notification type `report.scheduled` (category system, link `/reports/saved`, a fixed title with the date: never the figures and never the report's name), in the app and by email through the encrypted outbox unless the company, template or person turned the email off; then it moves the schedule to its next day.
- **Screens.** Reports gains "Save this report" (a dialog: name, the period as on screen or a rolling period, the filters on screen, roles to share with) and a "Saved reports" link. `/reports/saved`: the viewer's own and shared saved reports with owner, period and schedule, the note that schedules wait while the company does not send email. `/reports/saved/{id}`: the report run now under the viewer's access, Export CSV, and for the owner Edit, Schedule (cadence, day, time, recipients chosen from the people who can open it) and Delete. The notification links "Open saved reports".
- **IMP-074 design conflicts** (the design export's Schedule drawer and saved-report screens against the owner's rules, recorded here): (1) the design's Schedule drawer (`Reports.dc.html`) asks for a Format, which implies the report goes with the email; here the email carries a link only and never the data (the IMP-180 spec: "the email carries a link, never the data"), so the figures stay behind sign-in and the viewer's own permissions. (2) The design's Format choice (CSV, Excel, PDF) is not built: there is no attachment to format, and the on-demand export is CSV only. (3) The design's recipients are free-text email addresses ("Emails, separated by commas"); here they are picked from people of the company who can open the saved report (tenant isolation, and the spec's "recipients from the company"), re-checked at each send.
- **Agent defaults** (recorded, not owner decisions): quarters and financial years start on 1 April; "this" periods end today, "last" periods are whole; headcount counts on the period's last day; monthly and quarterly days 1 to 28 (every month has them); email ready means the sending switch plus an active key; one schedule per saved report and at most 50 recipients; the job every 15 minutes; CSV export only; deleting is a hard delete (shares, schedule and recipients go with it; the audit keeps the history); the period value is `fixed_dates`, not `fixed`, because the generated Go names of an enum value another enum shares (payroll's `fixed`) take a type prefix and would have renamed payroll's constants; a recipient who loses access is skipped at the send and removed only when the owner next saves the report or its schedule (KL-160). Limitations: KL-159 to KL-161.
- **Codex review** (`codex exec -s read-only`): no High. Medium: the CSV formula guard looked only at the first character, so text with blanks or a line break before `=`, `+`, `-` or `@` was not guarded; fixed (the first non-blank character is checked; unit cases red first). Medium: setting, changing or removing a schedule, and the job's send, changed the saved report's representation (its schedule) without changing its version, so the ETag stayed the same; fixed: the API gives the saved report a new version in the same transaction and the job does too (the integration assertion on setting a schedule was red first; the send and removal assertions and the database assertion were added with the fix and not run red). Nothing else found in tenancy, policies, definer functions, grants, permissions, the period and next-day computation, idempotency, audit or the email's content. Not re-reviewed after the fixes.

### IMP-182 and IMP-183: Simple appraisals (item 23; PERF-001), spec

- **Database:** `appraisal_cycles` (year, dates, status), `appraisals` (employee, self-review text, manager rating 1 to 5 with comments, HR sign-off); no goals, OKRs or pay linkage.
- **API:** HR opens a cycle; employees submit a self-review; managers rate their reports; HR signs off; ratings visible to the employee after sign-off.
- **Settings screen:** HR › Appraisals settings: the rating labels and the cycle dates (area `appraisals`); lockable; a signed-off cycle keeps its values.
- **Tests:** stage order; a manager rates only their reports; the employee sees the rating only after sign-off; no pay effect; lock.

### IMP-184: The real-API suite in one run (KL-115), spec

- Each real-API journey signs in with its own seeded accounts (as IMP-146 and later units already do) and signs out at the end; `security.spec.ts` uses a fresh account so other journeys' sessions do not count.
- The browser seed gains the accounts the older journeys share; the per-account sign-in limit is never reached in one run.
- **Test:** the whole `e2e/real-api` suite passes in one invocation against one API and one database. KL-115 closes.

### IMP-185 and IMP-186: Retention settings and the erasure tool (F7, amends item 18; BR-DATA-001; SEC-007, AUD-002), spec

- **Default:** keep indefinitely (item 18). **Retention settings per data category** (attendance punches and locations, leave, timesheets, documents, helpdesk tickets, notifications, ex-employee personal details and others), each "Keep indefinitely" by default (off), with a period when turned on; area `retention` in the IMP-152 framework (org admin; versioned, lockable). Statutory records (payroll, tax, PF/ESI, settlements, audit) have no erase option and say why.
- **Fixed rule:** the Aadhaar last 4 digits and card (IMP-170) are deleted at exit + 1 year, regardless of the settings.
- **Erasure tool:** HR (a new permission, all branches) erases an ex-employee's non-statutory personal data on request: a preview of what is erased and what is kept and why, a reason, confirmation, an audit record without the erased values; irreversible.
- **Job:** a daily retention job applies the turned-on periods and the Aadhaar rule, audited per run with counts.
- **Tests:** nothing deleted while every setting is off; a turned-on period deletes only older rows of its category; statutory rows never deleted; the erasure preview and result; the Aadhaar rule; tenant isolation; audit.
- **Not a compliance claim:** the legal adviser confirms the defaults (DPDP Act s.8(7) conflict recorded in BR-DATA-001).

### IMP-187 and IMP-188: EPF wage ceiling from 17 Sep 2026 (F4, verified; BR-PAY-001; PAY-001, PAY-009), spec

**Why a unit.** The statutory rule sets already take a new dated version (`statutory/defaults.go` holds the Rs 25,000 version from 2026-09-17, sourced as secondary), but a version is chosen for the whole wage month, so September 2026 would use one ceiling. The verified rule needs a split month and EPS details the engine does not yet have.

- **Source:** the 2026-09-17 version's source becomes "S.O. 5109(E), Gazette 17 Sep 2026 (read official 2026-12-16)", tag primary; still provisional, CA to confirm (PAYROLL_STATUTORY_SOURCES.md section 2).
- **Mid-month split:** when a ceiling version starts inside a wage month, the EPF, EPS and EDLI wage bases are prorated by calendar days on each side of the date (Sep 2026: 1-16 at Rs 15,000 ×16/30, 17-30 at Rs 25,000 ×14/30; EPFO FAQ Q7), generically for any version date, not hard-coded to September 2026. The run line shows both parts.
- **EPS:** employer 8.33% of wages up to the ceiling, rounded to the rupee, 50 paise up (Rs 2,083 at Rs 25,000); the Central Government 1.16% base stays Rs 15,000, shown on the run's statutory report for reconciliation only (never charged). EPF members outside EPS whose wages on 17 Sep 2026 are at or below Rs 25,000 are flagged to be enrolled in EPS from that date (HR confirms; G.S.R. 847(E)); new joiners above the ceiling are not EPS members.
- **Higher wages:** the existing per-employee higher-wage / joint-option flag is unchanged; flagged for the CA (EPS para 4(2) text; EPF Scheme 2026 paragraph not located).
- **ECR effect:** the ECR (IMP-178) uses the split EPF/EPS/EDLI wages and contributions for the month; one ECR per month.
- **Settings:** the ceiling and its date are a statutory setting in Payroll › Settings through IMP-152 (new versions only; approved months never recomputed); tagged "Provisional: CA to confirm".
- **Tests:** Sep 2026 split at wages Rs 20,000 (EPF wages Rs 17,333.33) and Rs 30,000; Aug 2026 all at Rs 15,000; Oct 2026 all at Rs 25,000; EPS rounding (Rs 2,082.50 to Rs 2,083); the 1.16% base never charged; the EPS enrolment flag; a split for an arbitrary future version date; an approved August run unchanged.

## IMP-152 as built: Policy settings framework (2026-12-16)

Built to the IMP-152 spec, API and screens in one unit.

- **Database (00071):**
  - `app.policy_setting_areas` with the nine areas of the spec (titles: Security and sign-in, Notifications, Attendance rules and shifts, Leave settings and types, Payroll settings and salary components, Exits and notice, Onboarding, Help desk, Project dashboard and planner).
  - `policy_setting_versions` (append-only) and `policy_setting_locks` (one open lock per area; a lock closes once; never deleted).
  - **A version is the whole area:** `app.policy_setting_snapshot` gives the store row's values plus each other covered table (`shifts`, `leave_types`, `salary_components`) as an array under its name. It is recorded by a deferred constraint trigger on every covered table (`zz_policy_setting_version`), so one transaction is one version, of the committed values; a transaction that changes nothing records nothing. The migration records each company's baseline (version 1, from the start, default source).
  - `effective_from` is the later of the company's today and the day after the last approved or disbursed regular payroll month (payroll-month areas); null for the baseline.
  - The lock guard (`a_policy_setting_lock`, BEFORE each row write on every covered table) refuses a bound user's write while the area is locked (ACB11); owner-level work is not refused.
  - `app.lock_policy_setting` and `app.unlock_policy_setting` (all-branch `organization.settings.manage`; reason 3-500 characters; audited `policy_setting.locked` / `.unlocked` with area and reason).
  - **Concurrency:** the guard takes a shared per-company-and-area advisory lock and the lock function the exclusive one, so a lock waits for writes in flight and a write that starts while a lock is being taken waits and is then refused.
- **API:** `GET /policy-settings`, `GET /policy-settings/{area}/versions`, `POST /policy-settings/{area}/lock` and `/unlock` as specified (403 when no area is visible, 404 for a hidden area's history, 409 `already_locked` / `not_locked`, 422 `/reason`). `module.Translate` maps ACB11 to 409 `setting_locked` once, so every existing settings write answers it; the settings writes that lacked a 409 in the contract now declare it.
- **Attendance:** late marks read the grace in force on each day (the last version dated on or before it, or the current setting without versions). The TestDayMarks test now proves a later grace change leaves past days alone, and a dated version changes them.
- **Screen:** Admin › Policy settings (`/admin/policy-settings`; menu item for all-branch holders of any owning permission, FileSliders icon). Each area is a card with: its version, "Applies" date, lock line, who changed it, source, "Provisional: CA to confirm" for statutory areas, the closed-period line and "Open settings". "History" opens a dialog with each version's values; covered tables' rows are named. Org admins get "Lock" / "Unlock", each asking for a reason. Owners of a locked area see "Read-only until an org admin unlocks it".
- **Owning screens:** the shared result mapping (`failMessage`) explains 409 `setting_locked` on every settings screen: "An org admin has locked this setting. Ask an org admin to unlock it on Policy settings."
- **Deviations from the spec:**
  - **No lock notice before a save:** the owning screens do not show a lock notice or switch to read-only controls ahead of a save. They explain the refusal when it comes (KL-121).
  - **Changes cannot be dated:** a change takes effect from today, or from after the closed payroll month. Users cannot pick a future date (KL-121).
  - **Periods:** only payroll months close periods. Leave years, tax years, settlements and approved timesheet weeks do not yet (KL-121; each later unit adds its own).
  - **Real-API journey:** it locks Help desk, not attendance. The help desk settings screen shows the refusal.
- **Codex review** (read-only): two Medium findings, no High and no Low. Both were accepted and fixed:
  - **Medium, lock race:** a write that had passed the guard could commit after a lock was taken.
    - Fixed with the shared and exclusive advisory locks.
    - Tests in `db/tests/two-connection.sh`: a write while a lock is held is refused, and a lock waits for a write in flight (shown with a `lock_timeout`). They were written before the fix but not run red first (see the evidence).
  - **Medium, covered tables not versioned:** shift, leave type and salary component changes were guarded but missing from the history.
    - Fixed with whole-area versions and the deferred trigger on every covered table.
    - Tests: `95_policy_settings.sql` (a shift rename and a new salary component each make a version) and the web history naming the rows (RED, then green).

## IMP-153 as built: BR-INT-001 follow-up (2026-12-16)

Built to the IMP-153 spec.

- **Contract:** `Integration.reason` gains `not_in_first_release` (additive; described as the owner's first-release decision, item 20). The integrations example shows it.
- **API:** the eSSL, HDFC salary file, Microsoft Teams and Slack entries carry `not_in_first_release` with the source "Owner decision 2026-12-16 (item 20)". TRACES keeps `blocked` with BR-INT-001. Microsoft 365 sign-in (`deferred`, AUTH-015) and Jira Cloud (`not_planned`, TIME-002) are unchanged.
- **Email:** over SMTP is decided, but no SMTP sender is built yet (IMP-172/173). The card still reads "Demo console" or "Not set up", never connected.
- **Web:** those four cards read "Not in the first release, by the owner's decision." with "Source: Owner decision 2026-12-16 (item 20)". The mock API and both e2e specs follow.

## IMP-154 and IMP-155 as built: Leave policy (2026-12-16)

Built to the IMP-154/155 spec: API and database (IMP-154), screens (IMP-155).

- **Database (00072):**
  - `leave_policy_settings` (one row per company, area `leave_policy`, period `leave_year`, statutory; HR with all-branch `leave.manage` updates it): leave law (`karnataka_shops_act` default, `osh_code`), caps 45 and 30, encashment rate (`higher_of_both` default, `gross_26`), sick leave code `SL` and paid on discharge, maternity 26 / 12 (two or more surviving children) / 12 (adoption, commissioning) weeks, 80 eligibility days, miscarriage 6 weeks, tubectomy 2 weeks, pregnancy illness 1 month, paternity 5 and bereavement 3 working days, medical bonus Rs 3,500, WFH monthly cap null (none). Source: "Owner decision 2026-12-16 (items 4, 5, 21, 30; F1 to F3); provisional, CA or legal adviser to confirm". Versions and the lock come from IMP-152.
  - `leave_types` gain `kind` (`regular`, `unpaid`, `maternity`, `paternity`, `bereavement`, `miscarriage`, `tubectomy`, `pregnancy_illness`), `accrual` (`monthly`, `yearly_upfront` default, `none`), `accrual_per_month`, `carry_forward_cap`, `lapse_at_year_end` (default true), `encash_on_exit`, with checks (a monthly rate; special kinds per event; a paid regular type has an allowance; unpaid is unpaid).
  - `leave_requests` gain the maternity facts (case, surviving children, expected delivery date).
  - `leave_refusals` (append-only, written by a trigger when a regular non-lapsing type's request goes from pending to rejected).
  - `leave_year_closings` and `leave_year_closing_lines` (append-only; a line accounts for the whole balance: carried + refused carried + lapsed + encashed). A closed year closes the leave policy's period (`app.policy_closed_through_of`: the later of the last closed year's 31 December and the last approved payroll month).
  - `work_from_home_requests` (status guard as leave; row security as leave requests; within 31 days), `app.attendance_wfh_days`.
  - `app.leave_entitlement_of` (owner only) and `app.leave_entitlement` (to the employee, their manager and leave readers covering them): monthly accrual credited on the first of each month from the joining month at the rate in the version in force that month; yearly days in January; plus days carried in from the previous year's close; null for special kinds and unlimited types. `app.settlement_earned_leave` reads it up to the LWD.
- **API:** `GET/PUT /leave/policy` (If-Match; `belowMinimum` lists each value under the chosen law's minimum with its section, never refused; 409 `setting_locked`; audited `leave.policy_updated`), `GET/POST /leave/year-closings` (preview with `confirm: false`; 409 `year_not_ended`, `already_closed`, `pending_leave`; audited `leave.year_closed`), `GET/POST /me/work-from-home`, `POST /me/work-from-home/{requestId}/cancel`, `GET /leave/work-from-home/{requestId}` (added so an approver never decides unseen), the type fields on the type operations, `carriedForward` on balances, maternity facts on applying, `workFromHome` on attendance days. Approvals dispatch `wfh.request`.
- **Rules:** balances and the apply check are as of today; beyond the balance the 409 names the company's unpaid type (items 4 and 30). Special kinds run in calendar days (paternity and bereavement in working days), may cross the year, and are refused over the policy's quantity for the event (after Codex: shared by the event's requests) (409 `over_entitlement`) or before the 80 days (409 `maternity_not_eligible`). The close carries up to the type's cap, or the law's when none is set; refused days beyond it; the rest lapses (Shops Act) or is encashed (OSH).
- **Settlement:** the encashment rate setting is read from the leave policy; `higher_of_both` takes the previous month's approved regular run gross over its working days less loss of pay when higher than fixed gross ÷ 26. Sick leave due (by the policy's code) is a new taxable earning `SICK_LEAVE_PAY` for a termination while on approved sick leave.
- **Screens:** Leave policy gets tabs "Types and requests" and "Policy" (`/hr/leave?tab=policy`, the path the IMP-152 area links to). The Policy tab shows every value with its unit, the source, "Provisional", the carry-forward rule in words, the closed-period line, the lock (read-only with who locked it and why), "Below the minimum of … (source)" under a value, and Close a leave year (Preview, then Close). The type dialog asks the kind, how days are given, the year's end and pay on exit. Leave shows "Request WFH", a Work from home card with this month's days against the cap, carried-forward days on balances, the maternity facts for a maternity type and the calendar-day note. The approvals inbox has a Work from home tab with the dates; attendance shows "Work from home" or "From home".
- **Deviations from the spec:**
  - `carry_forward_cap` null means the leave law's cap, not "no cap": a type without a cap of its own follows the law (45 or 30).
  - Leave types stay in the `leave` area (payroll-month periods); the new `leave_policy` area has the leave-year period.
  - OSH encashed days are recorded, not paid; on-demand encashment, the medical bonus earning, the nursing-break note, the maternity benefits notice and the creche are not built (KL-122, KL-123). WFH sends no notifications (KL-124). Balances are as of today (KL-125).
- **Codex review** (read-only): three Medium findings, no High or Low.
  - **Medium, maternity quantity reusable across requests:** accepted and fixed. One event's quantity is now shared by its pending and approved requests: a birth's by its expected delivery date; otherwise requests of the same type starting within the quantity's span (calendar days; 30 days for paternity and bereavement). Test: TestSpecialLeave (a second adoption request straight after the first is refused), written with the fix, not run red first.
  - **Medium, a closing line could record a negative balance as all zeros:** accepted and fixed. The close refuses with 409 `negative_balance` until HR adjusts the balance, and the line CHECK requires `balance >= 0`. Tests: `96_leave_policy.sql` (a negative line is refused) and TestLeaveYearClose (409, then closes after an adjustment), written with the fix, not run red first; the web message ran red first.
  - **Medium, OSH excess encashed without the employee's demand:** assessed, not changed. F2 says days above the cap "are encashed under OSH", with year-end encashment "on demand" as a separate right; the close encashes only the days above the cap, and the on-demand encashment is not built (KL-122). Recorded for the legal adviser.- **Real-API finding:** the first real-API run found that the policy form sent the read-only source, warnings and version back, and the closed body refused them with 422. The form now sends the values only (a unit assertion ran red first).
- **Page title:** "Leave & work from home", following the design export (`Leave.dc.html`).
- **Test-first record:** the database tests ran red first (`ACUBE_MIGRATE_TO=71`: `95_policy_settings.sql` and `96_leave_policy.sql` failed). The Go handlers and the settlement change were written before their tests; the Go integration tests were not run red first (their first run failed once, on a test that counted every company's versions). The web logic, the policy-settings line and the attendance words ran red first (four files failed, missing module or wrong words); the screens were written before `leave-policy-ui.test.tsx`.

## IMP-156 and IMP-157 as built: Attendance half day and "Absent?" flags (2026-12-16)

Built to the IMP-156/157 spec: API and database (IMP-156), screens (IMP-157). Owner decision 2026-12-16 items 2 and 3; BR-ATT-001 provisional defaults; no compliance is claimed.

- **Database (00073):**
  - `attendance_settings` gains `half_day_minutes` (270, 0 to 720; 0 turns half-day flags off) and `absent_flag_enabled` (true). Both are in the `attendance` policy area (IMP-152): versioned, audited (`attendance.settings_updated` with the changed keys), lockable; a change is dated after the last approved payroll month.
  - `attendance_flags`: one row per employee and day, kind `half_day` (with the minutes worked) or `absent`, status `open`, `confirmed_lop` or `dismissed`, who decided, when and a reason (3 to 500 characters); open exactly when undecided. Row security: the employee, their manager and attendance readers covering them read; an attendance manager covering the employee adds and removes open flags and decides, never their own (`decided_by` is always the caller). A decided flag is never deleted and never returns to open.
  - `app.attendance_flag_period_guard` (trigger): a flag dated in an approved payroll month cannot be added, decided or removed (SQLSTATE ACB12, 409 `period_closed`); a change into or out of `confirmed_lop` takes the payroll-leave lock (00038).
  - `app.payroll_unpaid_leave` also returns confirmed flags (an absence 10 tenths, a half day 5) within the employment dates, on days no approved leave or work from home covers (after Codex). A work-from-home decision now takes the payroll-leave lock as well.
- **The rules (`monthDays`):** a past day the employee's shift works, while employed, that is not a holiday, weekly off, approved leave (a half day too), approved work from home or a day with a pending correction: no worked time and "Absent?" on gives `absent`; worked time under the threshold gives `half_day` (exactly 270 minutes is not flagged; 269 is). The rule version in force on the day applies (a version that leaves a key out keeps the previous value).
- **API:** `GET /attendance/flags` (attendance.manage; from, to (at most 62 days; by default the first of last month to yesterday), status, kind, employeeId; keyset paging; `closedThrough`; each flag `frozen` when in an approved month). The listing is a committing read: it brings the open flags of the covered employees up to date (adds new ones, removes open ones the rules no longer give or give otherwise) and never touches decided ones or a frozen month. `POST /attendance/flags/{flagId}/decision` (`confirm_lop` or `dismiss`, reason; 403 own flag, 404 outside the caller's coverage, 409 `period_closed`, 409 `flag_outdated` when confirming a day the rules no longer flag; audited `attendance.flag_decided`); a decision can be changed while the month is open. A day in the month view carries its `flag` (HR's decision while the day is flagged, a confirmation always). `GET/PUT /attendance-settings` carry `halfDayMinutes`, `absentFlagEnabled` and `source` (the latest version's, else the area's default).
- **Payroll:** a confirmed flag is loss of pay as unpaid leave is (IMP-095): it shows in the run's inputs ("Absent (confirmed by HR)", "Half day (confirmed by HR)"), counts in compute, and a decision after compute makes approval answer 409 `leave_changed`.
- **Screens:** Attendance gets a "Flags for HR" tab (attendance.manage only): Open, Loss of pay, Dismissed and All; employee, day, flag, status with who decided and why; "Decide" (or "Change decision") opens a dialog with Confirm as loss of pay or Dismiss and a reason; frozen flags show "Payroll approved" and no action; the closed-period line. The rules card on Shifts & rules makes the Half day ("Under 4 h 30 m worked · flagged for HR", entered in hours, quarter hours, 0 to 12) and Absent? (on or off) rows editable, shows the source and "nothing is deducted until HR confirms", the closed-period line and an org admin's lock (read-only, with who and why). The Work from home row now reads "Requested and approved like leave · counts as present". The month calendar shows "Half day?", "Absent?" or "Loss of pay" on a day; the day panel says it in a sentence.
- **Agent defaults (recorded, not invented rules):** the threshold 0 turns half days off (the screen says "Off"); a pending correction holds a day's flag back until it is decided; a confirmation on a day that no longer qualifies is refused (409) while a dismissal is always allowed; flags are raised when HR lists them, not by a job (KL-126).
- **Deviations from the spec:** none in behaviour. Not built: notifications of a decision, a team view and reminders (KL-128); decided flags are not undone by later corrections (KL-127).
- **Codex review** (read-only): one Medium, no High or Low.
  - **Medium, a confirmed flag overlapping unpaid leave listed twice in the run's inputs while charged once:** accepted and fixed in the database: a confirmed flag on a day approved leave (any type, half days too) or approved work from home covers is no longer loss of pay, which also stops a later approved leave or WFH day being charged; work-from-home decisions take the payroll-leave lock so approval sees them. Test: `97_attendance_flags.sql` (a confirmed half day under approved half-day paid leave, then a confirmed absence under approved WFH, drop out; the WFH lock trigger exists), run red first (the first assertion failed: expected 0, got 1).
- **Mock e2e finding:** axe found `label-content-name-mismatch` on the decided rows' button (visible "Change", name "Decide on ..."). The button now reads "Change decision" and its name starts with it; a unit assertion was added with the fix (not run red).
- **Test-first record:** the database test ran red first (`ACUBE_MIGRATE_TO=72`: `16_audit_events.sql` and `97_attendance_flags.sql` failed, column `half_day_minutes` missing). The Go integration tests were written before the handlers and first ran red (404 for the unserved operations; the settings without the new fields); the shared rules code (`shiftdays.go`, `monthDays`) had been changed before that run. The web tests ran red first (missing modules `flags-logic` and `flags`; the rules card without the new rows).

## IMP-158 and IMP-159 as built: Approval reminders, escalation and delegation (2026-12-16)

Built to the IMP-158/159 spec: API and database (IMP-158), screens (IMP-159). Owner decision 2026-12-16 item 14; BR-APR-001 provisional defaults; no compliance is claimed. Nothing sends email.

- **Database (00074):**
  - `approval_settings` (one row per company, added with the company): `reminder_working_days` (2, 0 to 30), `escalation_working_days` (5, 0 to 60; 0 turns either off; escalation after the reminder when both are on) and `delegation_enabled` (true). Area `approvals` (owner `organization.settings.manage`; HR changes it through all-branch `leave.manage`; screen `/admin/approvals`): versioned with its source, audited (`approval.settings_updated`), lockable by an org admin (ACB11, 409 `setting_locked`); not period-based.
  - `app.approval_working_days(company, from, to)`: the days after `from` up to `to` that are not the company's weekly offs (Leave settings) or company-wide published holidays. Counted from the submission day in the company's time zone.
  - `approval_delegations`: from, to, start and end dates, reason (3 to 500), cancelled at. Never to oneself; one person's ranges never overlap (exclusion); the delegate is an active user holding `approvals.decide`; starts today or later; only `cancelled_at` changes, once, before the start; never deleted. Row security: the giver and the receiver read; the giver (deciding approvals, or `leave.manage`) adds and cancels.
  - `approval_step_events` (`reminded`, `escalated`; one of each per step at most; who and the working days): append-only, written by the job only; read by the person named or anyone who may see the step.
  - `app.approval_step_role(step)`: `approver`, `escalated` (the HR holder the step went to) or `delegate` (an active delegation of the approver covering today, delegation on, the delegate still deciding approvals; never a bank or PAN change); never the requester (after Codex). `app.bound_user_approves` also admits these, so every module's approver row security (leave, WFH, corrections, timesheets, claims, resignations, profile changes) lets them read and settle without module changes. The `approval_steps` update policy uses the role; `decided_by` is always the caller.
  - `app.exit_case_check` now asks who decided the manager step, not who it was assigned to, so a delegate or HR can accept a resignation (one condition replaced in place, asserted to occur once).
  - `app.approval_reminders_run(now)` (acube_worker only): for each pending step of an active company, a reminder to the approver once the reminder's working days have passed, and an escalation once the escalation's have, each written once (`ON CONFLICT DO NOTHING`) with an in-app notification (`approval.reminder`, `approval.escalated`, positions 45 and 46, email off) deduplicated per step. The escalation goes to the first active all-branch holder (by user ID) of the module's manage code: `leave.manage` (leave, WFH, timesheets, claims), `attendance.manage` (corrections), `exits.manage` (resignations), `employees.bank.manage` with `approvals.decide` (bank and PAN changes); never the approver or requester. The settings are read on every run, so a changed count applies at the next run.
- **Worker:** `jobs.ApprovalReminders` runs hourly (and on start) as a River periodic job on the maintenance queue of the worker command.
- **API:** `GET/PUT /approval-settings` (org admin or all-branch HR; If-Match; 422 out of range or escalation not after the reminder; 412; 409 `setting_locked`). `GET /me/approval-delegations` (given and received, with status scheduled, active, ended or cancelled, and whether delegation is on), `POST` (409 `delegation_off`, 409 `overlapping_delegation`, 422 for the delegate, dates, reason; audited `approval.delegation_created`), `DELETE /me/approval-delegations/{id}` (204; 409 `not_cancellable` once started or cancelled; 404 for someone else's; audited `approval.delegation_cancelled`), `GET /me/approval-delegates`. The inbox lists steps the caller may act on (assigned, escalated to them, or delegated to them today) with `actingAs`, `delegatedBy` and `overdue`; each step carries `remindedAt`, `escalatedAt` and `escalatedTo`. A decision is allowed for the role; the escalated HR holder needs no `approvals.decide`.
- **Screens:** Admin › Approvals (`/admin/approvals`, titled "Approval settings" in the administration menu and on the page, so it is not confused with the Approvals inbox link; org admin or all-branch HR): the reminder and escalation days ("0 turns ... off"), "Let approvers delegate", the source, the Provisional mark, an org admin's lock (read-only with who and why). The approvals inbox marks items "Overdue", "Escalated to you" or "For <approver>". Below it, Delegation: the caller's delegations given ("<delegate> decides for you") and received ("You decide for <approver>") with dates, reason and status; Cancel on a scheduled one; "Delegate approvals" opens a dialog (delegate, from, until, reason) with the API's refusals in words; when delegation is off it says so.
- **Agent defaults (recorded, not invented rules):** working days count from the day after submission; Overdue shows from the reminder's day (the escalation's with reminders off); with no escalation holder the step is not escalated and the job tries again hourly; a delegation's delegate must still decide approvals on the day; the job's interval is an operational default.
- **Deviations from the spec:** the job runs in the worker command (River), not an API loop beside the mailer (IMP-172 is not built); the spec named that loop. Not built: other lists showing delegated steps (KL-129), notices for delegations and email (KL-130), branch holidays (KL-131), ending a started delegation (KL-133).
- **Codex review** (read-only): one High, no Medium or Low.
  - **High, the requester could act on their own step if named as its approver:** `app.approval_step_role` returned `approver` before checking the requester, and the `approval_steps` update policy relies on it. The fix is accepted. The requester check now comes first, so the requester never has a role (the API's own 403 check stays). The test is `98_approval_reminders.sql` section 8: the role is null and a direct update changes nothing. The test was not run red.
- **Mock e2e finding:** the administration item and the inbox link were both named "Approvals", so the shell spec's strict link lookup failed. The admin item and page are now "Approval settings", with a unit assertion.
- **Test-first record:** the database test ran red first (`ACUBE_MIGRATE_TO=73`: `98_approval_reminders.sql` failed, `approval_settings` missing). The Go integration tests were written before the handlers but first ran after them, so they were not red. The web logic and screen tests ran red first (missing modules). The inbox marks test and the Codex regression test were not run red.

## IMP-160 and IMP-161 as built: Timesheet deadline and rules (2026-12-16)

This was built to the IMP-160/161 spec in two parts: the API and database (IMP-160) and the screens (IMP-161). It follows the owner decision of 2026-12-16 (item 15) and uses BR-TIM-001 provisional defaults; no compliance is claimed. Nothing sends email.

- **Database (00075):**
  - `timesheet_settings` has one row per company, added with the company:
    - `deadline_weekday` (1) and `deadline_time` (12:00), in the week after the timesheet week;
    - the week reminder (on, Friday 16:00) and the due reminder (on, Monday 10:00, which must come before the deadline);
    - `note_above_hours` (9; 1 to 12 in quarter hours; 12 means never);
    - `reopen_enabled` (on) and `done_percent_enabled` (off).
  - The settings form area `timesheets`, owned by `organization.settings.manage`. HR changes it through all-branch `leave.manage`, as approval settings do. Changes are versioned with their source and audited (`timesheet.settings_updated`). An org admin can lock it (ACB11, 409 `setting_locked`).
  - A new period kind, `timesheet_week`, closes through the Sunday of the company's current week. A change therefore applies to weeks from next Monday.
  - `app.timesheet_rules(week, version)` returns the rules a week follows: the given version, else the version in force on its Monday, plus the deadline as a timestamp in the company's time zone.
  - `timesheet_weeks` gains `late`, `rules_version` and `reopened_at/by/reason` (all three set together). `timesheet_entries` gains `note` (1 to 500 characters) and `done_percent` (0 to 100).
  - A definer trigger runs at submission. It records the rules version and sets `late` at the first submission (`submitted_at` after the deadline), keeping it through a return and a reopening. For the employee's own submission, it refuses a day over the threshold with no note on any of its entries (23514).
  - `app.reopen_timesheet_week(week, reason)` (acube_app) reopens a week for the step's approver or whoever decided it, never the employee, when the week's own rules allow it. It returns the week to draft without its request and records who reopened it and why. The week guard allows approved → draft only through this function, and the reopen columns are not granted to acube_app.
  - `timesheet_reminders` records each reminder once per person, week and kind. It is append-only.
  - `app.timesheet_reminders_run(now)` (acube_worker only) sends this week's reminder and last week's due reminder before the deadline. They go to active users whose employees are not exited, are on a non-closed project that week, and whose week is not submitted or approved. Notification types are `timesheet.reminder_week`, `timesheet.reminder_due` and `timesheet.reopened` (positions 47 to 49, email off).
- **Worker:** `jobs.TimesheetReminders` runs every 15 minutes (and on start) as a River periodic job on the maintenance queue. The interval is an operational default.
- **API:**
  - `GET/PUT /timesheet-settings`, for an org admin or all-branch HR (`module.NeedAllBranches`, now shared with approval settings). It uses If-Match and returns 422 for out-of-range values or a due reminder after the deadline, 412 for a stale version and 409 `setting_locked`. The response shows the source and `changesApplyFrom`.
  - Weeks carry `rules`, `late`, `overdue` (open after the deadline), `reopened` and `canReopen`. Summaries carry `late` and `overdue`. Entries carry `note` (blank means none) and `donePercent` (hidden, and refused with `done_percent_off`, while the week's rules have it off).
  - Submission refuses with 422 `/entries` `note_required`, naming the days.
  - `POST /timesheets/weeks/{id}/reopen` returns 403 for the employee or someone who is not the approver, 404 when the caller cannot see the week, 409 `not_approved` or `reopen_off`, and 422 for the reason. It notifies the employee in-app and is audited (`timesheet.week_reopened`).
- **Screens:**
  - **Timesheet settings** (`/timesheets/settings`, in the administration menu): the deadline, both reminders, the note threshold, reopening and Done %, with the source, the Provisional mark, the date changes apply from, and an org admin's lock (read-only, with who locked it and why).
  - **The employee's week:**
    - "Due Mon 7 Dec, 12:00" in the company's time zone, with "Submitted late" and "Overdue" marks.
    - The entry note, and a "before you submit" line naming the days that need a note. Submission is blocked until those days have one, and the API's refusal is explained.
    - Done % (field and "60% done") only when the company uses it.
    - A reopened week shows who reopened it and why.
  - **Team timesheets** (`/team/timesheets`, for approvers) and HR's weeks: the marks, a View dialog with the entries, notes and Done %, and for the week's approver a reason form to reopen.
  - The policy settings page says when a timesheet change applies.
- **Agent defaults (recorded, not invented rules):** `late` is fixed at the first submission. Reminders go only to people on a project that week and ignore leave (KL-136). A reopened week drops its approval request and is approved again after resubmission (KL-137). The 12-hour daily limit stays fixed (KL-135).
- **Deviations from the spec:**
  - No `timesheets.settings.manage` code was added. Org admin or all-branch HR own the settings instead, as approval settings (KL-134).
  - Team timesheets is not in the design export. It gives an approver a place to find an approved week (recorded under IMP-074).
- **Codex review** (read-only): one Medium and one Low; no High.
  - **Medium:** the team list showed only direct reports, so an approver who is not the manager could not find a week to reopen. Accepted. The team list (`team=true`) now also lists weeks whose step the caller is assigned or decided (row security still applies), and the contract description says so. After reopening, such an approver can no longer read the draft, so the endpoint answers from their view before the reopen, updated to the reopened state. Test: `TestReopenFromTeamList` ran red first (the week was absent from the list), then green.
  - **Low:** the settings operations name one permission. Not changed: the authorization schema takes one code, and `resourceCheck` already names both all-branch paths, as approval settings do.
- **Test-first record:**
  - The database test ran red first (migration 74: `timesheet_settings` missing).
  - The Go tests first failed to compile (`jobs.TimesheetReminders` undefined), so they were not red on behaviour.
  - The web tests ran red first (the settings module was missing; the POST body had no `note`).

## IMP-162 and IMP-163 as built: Pay cycle and salary structure template (2026-12-16)

This was built to the IMP-162/163 spec in two parts: the API and database (IMP-162) and the screens (IMP-163). It follows the owner decisions of 2026-12-16 (items 7 and 8, F3) with BR-PAY-002 and BR-PAY-003 as decided. Every value is a provisional default with its source; no compliance is claimed.

- **Database (00076):**
  - `payroll_settings` gains, with column comments giving each source:
    - `pay_date_rule`: `last_working_day` (default) or `fixed_day` (the existing `pay_day` of the month paid, its last day in a shorter month);
    - `input_cutoff_day` (25; 1 to 31, the month's last day when past it);
    - `rounding`: `nearest_rupee` only (each component half up, which the engine already did);
    - the template: `template_basic_percent` (50, of monthly gross), `template_hra_percent` (40, of Basic), `template_hra_metro_percent` (50), `hra_metro` (on: rule 279 of the Income-tax Rules 2026 lists Bengaluru; tagged verify with the CA), `ctc_includes_employer_costs` (on), `gratuity_percent` (4.81: 15/26 of a month's Basic a year of service, over 12 months);
    - `maternity_medical_bonus` (Rs 3,500, F3).
  - A check keeps Basic plus the larger HRA rate within the gross (`basic * (100 + max(hra, metro)) <= 10000`), so Special allowance is never negative. The Go handler and the screen apply the same rule first.
  - The columns sit on the existing `payroll` area of the IMP-152 framework, so they are versioned, audited and locked with it (ACB11, 409 `setting_locked`). A change takes effect after the last closed (approved) payroll month.
  - `app.payroll_pay_date(period)` (for `payroll.runs.manage` or `payroll.settings.manage` holders; owner-only `_of` form): the fixed day, or the last day of the month whose weekday is not a weekly off (`leave_settings.weekly_off_days`, default Saturday and Sunday) and is not a holiday of a published company-wide calendar (branch calendars are not used); the month's last day if every day is off.
  - `app.payroll_input_cutoff_day_of(tenant, period)` (owner only): the cutoff day by the payroll version in force on the month's last day (the first version for a month before it, 25 when there is none). A later change never moves a past month's cutoff. `app.payroll_input_cutoff_of` gives the instant: the start of the next day in the company's time zone.
  - `app.payroll_run_cutoff(run)` and `app.payroll_run_after_cutoff(run)` (run readers: `payroll.runs.view`, `manage` or `approve`; regular runs only). The second lists, for people with a line on the run: salary revisions in force by the month's end created after the cutoff; approved unpaid leave overlapping the month decided after it; HR-confirmed loss-of-pay flags in the month decided after it; claims the run pays verified after it; and loans whose recovery starts in the month approved after it.
- **API:**
  - `GET/PUT /payroll/settings` carry the ten fields. They are optional on PUT, so an older client's body keeps the stored values. Errors: 422 for a range or enum, and `over_gross` on `/templateHraPercent` or `/templateHraMetroPercent`.
  - `POST /payroll/runs`: `payDate` is now optional. Without it, the pay date comes from the rule.
  - `GET /payroll/runs/{id}` gains `inputCutoff` (null for off-cycle and settlement runs) and `afterCutoff` (oldest first).
  - `POST /payroll/salary-structures/from-template` (`payroll.salary.manage`, idempotent, audited `salary_structure.created`) builds BASIC (percent of CTC), HRA (percent of Basic, the metro rate when marked) and SPECIAL (balance). It needs active earnings with those codes (409 `template_components`) and a unique name (409 `name_taken`). With `monthlyGross`, it returns the month's split and the CTC with the employer's PF (EPF and EPS on PF wages after the Code on Wages test and the ceiling in force, when PF is deducted) and the gratuity provision. A later template change builds new structures only; existing structures keep their lines.
  - `structure.Template` and `structure.FromGross` do the split in Go with unit tests.
- **Screens:**
  - **Payroll › Settings:** "Pay schedule" gains the pay date rule (pay day shown only for a fixed day), the inputs cutoff, and the rounding line. A new "Salary structure template" section holds the three percentages, the metro switch (with the rule 279 note and "verify with the CA"), employer costs in CTC, the gratuity percentage and the maternity medical bonus, with a Provisional mark. The page shows the payroll area's source. Under an org admin's lock it shows who locked it and why, with every field disabled and no Save button. Field errors come from the form's own checks and from the API's 422 pointers.
  - **Payroll › Salary:** "From the template" opens a dialog that takes a name and an optional monthly gross. It shows the split and the CTC until the dialog is closed.
  - **Opening a monthly run:** the pay date is optional ("Pay date (optional)"); empty means the rule. Off-cycle runs still need a date.
  - **A run's Review tab:** "Inputs after the cutoff", with the cutoff date and each late input (who, what, its date or reference, when recorded). It is informational and does not block approval.
- **Deviations from the spec:**
  - There is no `salary_structure_templates` table. The template is a set of columns on `payroll_settings`, so the existing payroll area's versions and lock cover it (KL-140).
  - Late inputs are flagged on the run, not moved to the next month. Moving them needs arrears for each kind of input (KL-138).
  - The maternity medical bonus is a setting with no component or automatic payment (KL-141).
  - Rounding has one value (KL-139).
- **Agent defaults (recorded, not invented rules):** the metro switch defaults on (Bengaluru); employer PF in CTC is EPF plus EPS (12%), without EDLI and admin charges; gratuity is 4.81% of Basic; the after-cutoff list is computed when the run is read, for people on the run.
- **Codex review** (read-only): one High, one Medium and a test gap.
  - **High:** CTC is said to include the employer's PF and gratuity, but a salary recorded on a template structure splits its whole "annual CTC" into earnings, so the employer costs come on top. Not changed in the engine, with the reason: the engine's annual CTC has always been the gross (IMP-078), and reserving employer costs inside an entered CTC changes every structure and payslip, which is a separate change. The dialog now says plainly that the structure splits the gross and that payroll records the gross shown. KL-140 records the deferral.
  - **Medium:** the dialog's split and CTC are lost on a reload. Not changed: the structure itself is saved, and its lines and description record the split. The breakdown is a preview for a chosen gross. The structure's CTC preview on Payroll › Salary still splits any figure.
  - **Test gap:** the integration test covered only late salary revisions. Accepted. `TestRunFlagsLateLeaveAndLossOfPay` checks the leave and loss-of-pay sources: listed when late; not listed when before the cutoff, paid, next month's, pending, or an open flag. It passed on its first run; it was written after the code. Claims and loans are still checked only by the database test's function-text checks (KL-138).
- **Test-first record:**
  - `100_pay_cycle.sql` ran red at migration 75 (column `pay_date_rule` does not exist); every other file passed.
  - The Go integration tests and the structure unit tests were written in staging before the handlers were copied in, but were first run after them, so they were not red on behaviour.
  - The web tests were written with the screens and were first run after them, so they were not red first. One locked-state assertion failed on its first run: jsdom does not reflect a disabled fieldset in `.disabled`. It now checks `:disabled`.
  - The contract test's idempotent count was raised from 48 to 49 for the new operation before it was run, so it was not run red.

## IMP-164 and IMP-165 as built: Loans and advances settings (2026-12-16)

This was built to the IMP-164/165 spec in two parts: the API and database (IMP-164) and the screens (IMP-165). It follows the owner decision of 2026-12-16 (item 12; BR-LOAN-001): salary advances only, personal loans off and switchable on later. Every value is a provisional default with its source; no compliance is claimed.

- **Database (00077):**
  - `loan_settings`, one row per company (a new company gets its own through a definer trigger on `tenants`), with column comments giving each source:
    - `advances_enabled` (on), `advance_net_percent` (100: one month's net pay of the latest paid monthly payslip; 1 to 100, so a company may lower the owner's limit but not raise it), `advance_min_months` 2 and `advance_max_months` 6; an advance is always interest-free;
    - `personal_loans_enabled` (off), and the IMP-108 values kept for when they are switched on: `loan_limit` Rs 3,00,000, `loan_min_service_years` 1, `loan_min_months` 2 and `loan_max_months` 24, `loan_interest_free_up_to` Rs 20,000, `loan_annual_rate_bp` 600;
    - `share_guideline_percent` 40 (flagged on the page, never refused).
  - Checks: whole rupees, ranges, the shortest tenure not above the longest; never deleted.
  - RLS: read by all-branch holders of `payroll.settings.manage`, `payroll.salary.manage` or `payroll.salary.view`; changed (column grants only) by all-branch `payroll.settings.manage`.
  - Area `loans` of the IMP-152 framework (sort 13, period kind `none`: a change applies from the company's today, screen `/payroll/settings/loans`): a baseline version per company, the version trigger and the lock guard (ACB11, 409 `setting_locked`).
  - `app.loan_rules_of(tenant)` (owner only) and `app.loan_rules()` (any bound user): the values in force with the latest version, its source and date.
  - `employee_loans.settings_version`: the version a request was made under (null for older requests), set by the database. A BEFORE INSERT definer trigger refuses, for bound users, a product that is off (ACB13, 409 `product_off`), a tenure outside the version's range, an advance without a paid regular payslip or above the version's share of its net pay (floored to the paisa, as the API does), a personal loan above its limit, and a rate other than the version's (0 for an advance; the version's rate on a personal loan above the interest-free amount) (23514). Approval, rejection, cancellation and recovery of an existing loan never read the settings, so a switch never changes its terms.
- **API:**
  - `GET /loan-settings` (the three reader permissions, all branches) and `PUT /loan-settings` (`payroll.settings.manage`, all branches; If-Match, 412/428; audited `loan.settings_updated`). 422 for a range (pointer to the field); a locked area is 409 `setting_locked`. The PUT body's month ranges are a closed `MonthRangePut`; `PolicySettingArea` gains `loans`.
  - `GET /me/loans`: each product carries `offered`, and the reason `off` when the company does not offer it; the advance limit is the share of net pay; the rule carries `version` and `advanceNetPercent`.
  - `POST /me/loans` and `GET /me/loans/quote`: a product that is off is 409 `product_off` (also when it is switched off between the read and the insert, from ACB13). The advance limit message names the share.
  - Package `loanplan`: `FromSettings` builds the rule from the company's values (the perquisite threshold stays the coded tax value, BR-TAX-002); `Plan` refuses a product that is off (`ErrOff`); `AdvanceLimit` floors net pay times the percentage.
  - Demo data: Lakshmi's pending request is now an advance (personal loans are off by default).
- **Screens:**
  - **Payroll › Settings › Loans and advances** (`/payroll/settings/loans`, linked from Payroll settings): Salary advances (offer, share of net pay, months), Personal loans (offer; the values kept and disabled while off), and the repayment guide; a Provisional mark, the area's source, the lock note (read-only under an org admin's lock, and for readers). Saving says the change applies to requests made from now on and loans already requested keep their terms. Field errors come from the form's checks and the API's 422 pointers.
  - **My loans (`/loans`):** only the products the company offers are shown in the key figures, the cards, the planner and the request form (no type choice when one is offered; the button and dialog say "Request an advance"); "Not offered" as a reason; a page with nothing offered says so; the advance limit names the company's share; "Good to know" drops the loan-only notes when loans are off.
- **Deviations from the spec:** none in scope. The share guideline is a setting but only flags (as before).
- **Agent defaults (recorded, not invented rules):** the advance limit is a percentage of net pay (100 = the owner's "one month's net", also the ceiling); readers of the settings are the salary readers as well as the settings holder; the period kind is `none` (a change applies to requests from the company's today).
- **Codex review** (read-only): two High and one Medium.
  - **High (fixed):** the advance limit was checked only by the API; a direct insert as `acube_app` could exceed the share of net pay. The guard now reads the latest paid regular payslip's net pay (as the API does) and refuses an advance without one, or above the share. Tests were added first and ran red; `73_employee_loans.sql` gives its two borrowers a paid July payslip (fixture data).
  - **High (not a defect, wording changed):** the test "not over one month" was read as a net-pay check; it is the tenure (1 month is below the minimum of 2), and it passed for that reason. Renamed "not recovered in a single month".
  - **Medium (fixed):** the share of net pay could be set up to 300%, above the owner's "up to one month's net pay". The ceiling is now 100% in the database check, the Go validation and rule, the contract (`maximum: 100`) and the form. Tests for 101% were added first and ran red (database, loanplan, form).
- **Test-first record:**
  - `101_loan_settings.sql` ran red at migration 76 (relation `loan_settings` does not exist); every other file passed.
  - The Go integration tests (`TestLoanSettings`, the adapted `TestLoans`) ran red against the version-76 test template (500 and relation missing) before it was rebuilt, then passed. The `loanplan` settings tests were written with `settings.go` in staging and first run after it, so they were not red on behaviour.
  - The two new `loans.test.tsx` cases ran red against the screen at HEAD (2 failed, 14 passed); `loan-settings.test.tsx` was written before its screen existed in the repository but was first run with it.
  - The Codex fixes were test-first, as above.

### IMP-189 and IMP-190: A CTC that holds the employer's costs (item 7; BR-PAY-002; the Codex High finding on IMP-162; KL-140, KL-138), spec

The Codex review of IMP-162 found, at High, that CTC is meant to include the employer's PF and gratuity when "employer costs in CTC" is on, yet a salary's "annual CTC" was split whole into earnings, so the employer's costs came on top. This unit fixes that. It is in two parts: the API and database (IMP-189) and the screens and records (IMP-190). Every statutory value stays a provisional default with its source; no compliance is claimed.

- **Basis on the structure, fixed once built (database, 00078):**
  - `salary_structures.ctc_basis` is `gross` or `with_employer_costs`.
    - `gross`: the CTC is the gross and is split whole into earnings, as before (IMP-078).
    - `with_employer_costs`: the CTC holds the employer's costs.
  - A structure built from the template takes `with_employer_costs` when `ctc_includes_employer_costs` is on when it is built, and `gross` when it is off. A structure built by hand is `gross` unless the request says otherwise.
  - The basis cannot change once the structure exists (no UPDATE grant, and a composite foreign key from salaries).
  - Every structure that exists before 00078 is `gross`, including those built from the template under IMP-162. So no recorded salary changes, and no future salary on an existing structure changes either. To use the new basis, payroll builds a new structure from the template.
- **The salary records its basis and the reserved costs (database):**
  - `employee_salaries` gains:
    - `ctc_basis` (the structure's, enforced by the foreign key `(tenant_id, structure_id, ctc_basis)`);
    - `employer_pf`, `employer_esi`, `gratuity_provision` and `ctc_rounding` (zero on the gross basis, by a check);
    - `monthly_gross`, generated as the monthly CTC (half up to the paisa) less those four.
  - A check keeps the gross positive on the new basis and the rounding under Rs 100.
  - The salary's lines (`employee_salary_lines`) split `monthly_gross`. Runs, payslips, arrears and settlements already read those lines, so they pay the derived gross without any change to the engine.
  - Existing rows are backfilled to `gross` with zero costs: their `monthly_gross` is the old monthly CTC and their lines are unchanged.
- **Solving the circularity (API, `structure.GrossFromCTC`):** the employer's costs depend on the split of the gross, and the gross is the CTC less the costs. The solver finds the largest whole-rupee monthly gross G whose split and costs fit in the monthly CTC:
  - It uses a binary search, because the cost of G never falls as G rises.
  - Each line is rounded half up to the rupee, as the split always was (`rounding` = `nearest_rupee`).
  - The employer's PF is EPF plus EPS, 12% of PF wages after the Code on Wages test (the line wage classes, 50%). The PF wage ceiling is the dated one in force on the last day of the effective month (Rs 15,000 before 17 Sep 2026 and Rs 25,000 from then, provisional). This is the date the run uses. EDLI and admin charges are not counted, as before.
  - The employer's ESI is 3.25%, rounded up, of the gross, when the company deducts ESI, `ctc_includes_employer_esi` is on and the gross is within the ESI ceiling (Rs 21,000) by the rule at the start of its contribution period. ESI is solved twice:
    - first as covered;
    - if that gross is over the ceiling, again without ESI (that gross is larger, so it is over the ceiling too).
    - A CTC that fits both ways is taken as covered.
  - The gratuity provision is the company's `gratuity_percent` (4.81) of the BASIC line, rounded to the rupee.
  - What is left of the monthly CTC is `ctc_rounding`: a few rupees at most, never paid and shown.
  - A CTC that does not cover the costs and the fixed lines is 422 `under_costs` on `/annualCtc`.
  - A structure on the new basis needs a BASIC line, which is not a percentage of Basic, and a balance line (422 on `/lines`).
- **Basic is a percentage of gross (owner item 7; KL-140 text):** a `percent_ctc` line is a percentage of the monthly amount the structure splits. On the gross basis that is the CTC, which is the gross. On the new basis it is the derived gross. So the template's Basic is 50% of gross on both bases, as the owner decided. The KL-140 wording "percent of CTC" is corrected.
- **New setting:** `payroll_settings.ctc_includes_employer_esi` (on). It is in the payroll area of the IMP-152 framework, so it is versioned, audited and locked with the area. Its source: an agent default of 2026-12-16. Owner item 7 names PF and gratuity. Employer ESI is reserved where it applies, to confirm with the owner or the CA. No other new value is introduced. The gratuity percent and the employer-costs switch already exist.
- **API:**
  - `SalaryStructure.ctcBasis`; `SalaryStructureWrite.ctcBasis` (optional, create only; on replace a different value is 422 `/ctcBasis` `fixed`).
  - `SalaryPreviewRequest.effectiveFrom` (optional, today by default) dates the statutory rules.
  - `SalaryPreview` and `EmployeeSalary` gain `ctcBasis`, `monthlyGross`, `employerPf`, `employerEsi`, `gratuity` and `rounding`.
  - `SalaryTemplateBreakdown` gains `employerEsi`.
  - `PayrollSettings` and `PayrollSettingsWrite` gain `ctcIncludesEmployerEsi` (optional on PUT).
  - Recording a salary derives and stores the split on the structure's basis, with the settings and the rules on the effective date.
- **Screens (IMP-190):**
  - **Payroll › Salary:** each structure shows its basis ("CTC includes employer costs" or "CTC is the gross"). A new structure chooses its basis. The CTC preview on a with-costs structure shows the lines, the monthly gross, the employer's PF, ESI, gratuity and rounding, and the monthly and annual CTC. The salary history shows the monthly gross beside the CTC.
  - **The template dialog** says which basis the new structure takes and, on the new basis, that a salary's CTC reserves the employer's costs. The old advice to record the gross is withdrawn.
  - **Payroll › Settings:** the template section gains "Employer ESI in CTC", with a Provisional mark and its source.
- **KL-138 (late inputs moved to the next month): not built in this unit, recorded precisely.** Payroll keeps flagging late inputs (flag-only), and no flag-or-defer setting is added. The reasons:
  1. Unpaid leave and loss of pay cannot be recovered next month. Arrears pay only a positive difference (`payrun.Arrears`: "a back-dated decrease is never recovered"). Leave deferred from month M would never be deducted.
  2. Loans: moving the first instalment shifts the schedule (`loanplan`), which IMP-164/165 are changing in the same period.
  3. Defer by default (the spec's default) leaves unpaid everyone whose salary is first recorded after the month's cutoff. This happens at a company's first payroll and with a back-filled salary, because their run would not see the salary. It needs an owner decision on exceptions.
  4. Salary revisions and claims could be deferred (the arrears of IMP-093 would pay a late revision next month, and an unpaid claim stays for the next run). Deferring only those two kinds while flagging the others is a partial rule that needs the owner's choice.
  - KL-138 stays open with these reasons. What this unit leaves open is recorded as KL-143.
- **Tests:**
  - **Unit (`structure/ctc_test.go`, red first):** worked examples at both PF ceilings and with ESI; the ESI ceiling sweep; the invariants over many CTCs (lines add to gross; gross, costs and rounding add to the CTC; one more rupee would not fit; rounding under Rs 5); refusals.
  - **Database (`103_ctc_basis.sql`, red at 77):** basis default and fixity; the composite key; the gross-basis check; the generated gross; the costs bounds; the setting's default, version and lock.
  - **Integration:** record on a with-costs structure, check the stored costs and lines, then run the month and check that the run's gross is the derived gross and that the employer's PF on the run equals the reserved PF. A gross-basis salary is unchanged. The preview agrees with the record. Template structures take the basis from the setting. 422s. The ESI setting round trip and lock.
  - **Web:** the basis on the structure and its preview rows; the structure form's basis; the template dialog's wording; the settings switch; history's gross.
  - **Mock e2e with axe:** the salary screens.
  - **Real-API e2e:** the salary template spec records a salary on the new basis.

## IMP-189 and IMP-190 as built: A CTC that holds the employer's costs (2026-12-17)

This was built to the IMP-189/190 spec in two parts: the API and database (IMP-189) and the screens (IMP-190). It follows the owner decision of 2026-12-16 (item 7; BR-PAY-002) and fixes the deferred Codex High finding on IMP-162. Every statutory value is a provisional default with its source; no compliance is claimed.

- **Database (00078):**
  - `salary_structures.ctc_basis` (`gross` by default, or `with_employer_costs`), with `UNIQUE (tenant_id, id, ctc_basis)`; the application may set it on insert only.
  - `employee_salaries`: `ctc_basis`, `employer_pf`, `employer_esi`, `gratuity_provision`, `ctc_rounding` (0 to under Rs 100), all zero or `gross` by default, and `monthly_gross` generated as the monthly CTC (half up to the paisa) less the four. Checks: no costs on the gross basis; a positive gross on the new basis. The foreign key `(tenant_id, structure_id, ctc_basis)` keeps a salary's basis its structure's and stops the owner moving a structure's basis from under its salaries. Insert grants only.
  - **Line sum (Codex High, fixed):** `app.check_salary_gross_lines()` (definer trigger, search path pinned, owner only) runs as the deferred constraint triggers `employee_salaries_lines_sum` and `employee_salary_lines_sum`: at the end of the transaction that records a with-costs salary or touches one of its lines, the lines must add up to `monthly_gross` (23514). Gross-basis salaries keep the IMP-078 rules. The fingerprint moves 448 to 449 (`ec62571bc7620835709556fddd89b158`); without the function it equals the previous value.
  - `payroll_settings.ctc_includes_employer_esi` (on), with insert and update grants; part of the `payroll` area (versioned and locked with it).
  - Existing rows: every structure and salary is `gross` with zero costs, so their `monthly_gross` is the monthly CTC and nothing they pay changes.
- **API:**
  - `structure.GrossFromCTC` finds the largest whole-rupee gross whose split and reserve fit in the monthly CTC (binary search; "under the fixed lines, or within the CTC" holds up to that gross and not beyond). ESI: solved as covered; if that gross is not covered, solved without ESI. **Codex Medium (fixed):** when no gross fits with ESI reserved, the gross solved without ESI is taken if it is not covered (before, the CTC was wrongly called too small; for example fixed Basic Rs 15,000 at Rs 23,533 a month now gives Rs 21,011). `Reserve.CostsOn` gives the costs of a given gross for the template breakdown.
  - The handlers' reserve (`payroll/ctc.go`): PF by the rule in force on the last day of the effective month, on Code on Wages PF wages from the lines' wage classes (as the run); ESI by the rule at that month end, coverage by the rule at the start of its contribution period; ESI only when ESI is deducted and `ctcIncludesEmployerEsi` is on; gratuity at the settings' percentage of BASIC.
  - Structures: `ctcBasis` on create (default `gross`; 422 `/ctcBasis` for another value); fixed on replace (422 `fixed`); the new basis needs a BASIC line that is not a percentage of Basic (422 `no_basic`) and a balance line (422 `needs_balance`). From the template: the basis follows `ctcIncludesEmployerCosts` at the time; the breakdown adds `employerEsi`.
  - Preview takes `effectiveFrom` (today by default) and returns the basis, gross, costs and rounding; a CTC under the costs is 422 `/annualCtc` `under_costs`. Recording a salary stores the same split with its costs. Runs, payslips, arrears and settlements read the stored lines, so they pay the derived gross with no engine change.
- **Screens:** Payroll › Salary says what each structure's CTC covers, words its rules "of gross" on the new basis, lets a new structure choose its basis (fixed afterwards), previews the monthly gross, employer PF, ESI, gratuity and rounding, and shows each revision's monthly gross in the history. The template result shows the employer's ESI and says how a salary on the structure treats its CTC. Payroll › Settings gains "CTC also includes the employer's ESI". Error words for `under_costs`, `needs_balance` and `fixed`.
- **Deviations from the spec:** the real-API spec previews a CTC on the new basis rather than recording a salary (recording and the run are covered by `TestSalaryWithEmployerCostsInCTC`); no new mock e2e spec (the existing salary and pay cycle specs, with axe, cover the changed screens, and the mock data gains a structure on the new basis).
- **KL-138:** not built, for the four reasons in the spec; recorded in KL-138. **KL-140:** partly resolved (Basic is a percentage of gross; template structures reserve the employer's costs). **KL-143:** added (the gross is fixed at the start month's rules; EDLI, admin charges and the ESI disability ceiling are not counted; the basis is fixed).
- **Agent defaults (recorded):** the ESI-in-CTC switch (on); the basis lives on the structure and is fixed; existing structures stay `gross`; when a CTC fits both with ESI (covered) and without it (a larger, uncovered gross), the covered one is taken.
- **Codex review** (read-only): one High, two Medium, one Low.
  - **High (fixed):** the database did not hold the lines to the stored gross. Fixed by the deferred line-sum check; `103_ctc_basis.sql` ran red first (the named checks did not exist), then passed. The stored costs are not recomputed by the database (they follow statutory rules the API holds); they are bounded and add up to the CTC by the generated column.
  - **Medium (fixed):** the solver near fixed lines. A scan of every whole-rupee gross over three structures with fixed lines found one wrong answer (no gross fits with ESI, an uncovered one fits without); the test ran red, then the fix passed it.
  - **Medium (not a defect):** structure lines can be replaced after a salary is recorded. Nothing that pays reads structure lines: runs, arrears, payslips and settlements read the salary's own stored lines (IMP-078), so only new salaries follow the change. `TestSalaryWithEmployerCostsInCTC` now changes the structure's Basic to 40% after recording and checks that the salary's lines and the run's gross are unchanged.
  - **Low (fixed):** the ESI switch's hint now says what on and off do.

## IMP-166 and IMP-167 as built: Reimbursement settings and bill uploads (2026-12-17)

This was built to the IMP-166/167 spec in two parts: the API and database (IMP-166) and the screens (IMP-167). It follows the owner decision of 2026-12-16 (item 13; BR-CLM-001): the six business expense types, a bill upload above Rs 500, every claim to the manager and then payroll, paid with the next salary, and tax-free benefit types off until the CA sets them. Every value is a provisional default with its source; no compliance is claimed.

- **Database (00079):**
  - `claim_settings`, one row per company (a new company gets its own through a definer trigger on `tenants`), with column comments giving each source: `bill_threshold` Rs 500.00 (0 to 10,00,000; a claim above it needs an uploaded bill, at it none), `manager_first` (on: every claim goes to the claimant's approver first), `benefit_types_enabled` (off). Never deleted. RLS: read by all-branch holders of `payroll.settings.manage`, `payroll.salary.manage` or `payroll.salary.view`; changed (column grants only) by all-branch `payroll.settings.manage`. Audit action `claim.settings_updated`.
  - Area `claims` of the IMP-152 framework (sort 14, period kind `payroll_month`: a change applies from the company's today, or the day after the last approved payroll month; screen `/payroll/settings/reimbursements`). It covers `claim_settings` and `claim_types`: both carry the version trigger and the lock guard (ACB11, 409 `setting_locked`), so an org admin's lock freezes the threshold, the switches and the types; claims go on under a lock. A baseline version per company.
  - `app.claim_rules_of(tenant, day)` (owner only) and `app.claim_rules()` (any bound user, on the company's today): the values of the latest version in force on that day, with its version, source and date.
  - `reimbursement_claim_files`: a claim's bills (up to five), inserted by the claimant before the claim row in the same transaction; the claim reference is a deferred foreign key (tenant, claim, employee), checked at commit. A definer guard refuses a file that is not the caller's own ready (scanned) `claim_bill` upload, one already on a claim (unique), a sixth, a row for someone else, or a row for a claim that already exists. Append-only. Read by the claimant, the claim's approver and all-branch salary readers; run managers, who read claims to compute runs, see the amounts only (as for tax proofs).
  - `reimbursement_claims.settings_version`: the version a claim was submitted under (null for older claims), set by a BEFORE INSERT definer trigger, which also refuses, for bound users, a benefit type while benefit types are off (ACB13), a claim with no approval request while `manager_first` is on and the claimant has an approver other than themselves (23514), a claim whose approval request does not name the claimant's approver at its first step (23514; from the Codex review), and a claim above the version's threshold without bills (23514). Bills set `bill_kept`. Approval, verification, payment and withdrawal never read the settings, so a change never moves a claim already submitted.
  - `app.bound_user_reads_file` gains its `claim_bill` branch (the claimant, the claim's approver, salary readers); downloads follow (00057). The Down section restores 00059's function.
  - Files purpose `claim_bill` (Go `files.Policies`: PDF, PNG or JPG, 10 MB, five a claim; the claimant uploads).
- **API:**
  - `GET /claim-settings` (the three reader permissions, all branches) and `PUT /claim-settings` (`payroll.settings.manage`, all branches; If-Match, 412/428; audited `claim.settings_updated`; 422 `/billThreshold`; a locked area is 409 `setting_locked`). The answer carries the source, the date the latest values apply from and `changesApplyFrom`. `PolicySettingArea` gains `claims`.
  - `POST /me/reimbursements` takes `billFileIds` (up to five): above the threshold without one is 422 `/billFileIds` `bill_required`; a file that is not the caller's ready `claim_bill` upload, or is on another claim, is 422 `/billFileIds` `unusable`; the same file twice is `duplicate`; a benefit type while off is 422 `/typeId` `benefit_off` (also when switched off between the read and the insert, from ACB13). With `manager_first` on, every claim gets the approval request; off, the type decides (IMP-111).
  - Every claim carries `bills` (the files its reader may read); `GET /me/reimbursements` carries `rules` (the values in force, with version and source) and leaves out benefit types while they are off.
  - Package `claimplan`: `Settings`, `CheckClaim` (offered, at most five bills, then IMP-111's checks with an upload counting as a bill, then the upload above the threshold), `ManagerStep`; the owner's suggested set from 2026-12-16 (TRAVEL, CONVEY, FOOD, INTERNET, ENTERTAIN, OTHER: business, actuals, manager step, no bill required by type, not taxed), so "Add suggested types" offers six types; the IMP-111 set stays in force before that date.
  - Demo data: the six types; each demo claim carries an uploaded sample bill and goes to the claimant's approver before payroll.
- **Screens:**
  - **Payroll › Settings › Reimbursements** (`/payroll/settings/reimbursements`, linked from Payroll settings): the threshold ("Upload a bill above (₹)"), "Every claim goes to the manager first, then payroll" and "Allow tax-free benefit claims", with a Provisional mark, the source, the date the values apply from, and the lock note (read-only under an org admin's lock, and for readers). Saving says the change applies to claims submitted from the day it applies; claims already submitted keep their terms.
  - **Reimbursements (`/reimbursements`):** the claim form has the bill upload (drop zone, up to five, each scanned; "Upload the bill (required)" above the threshold; the "I have the bill" switch only at or below it), says who decides by the company's rule, and puts the API's bill and benefit refusals on their fields. Only offered types are listed (the API leaves out the rest).
  - **The claim record** (employee, approver and payroll): the uploaded bills, each downloadable through a short-lived link; "1 bill uploaded" in the Bill row.
- **Deviations from the spec:** none in scope. The threshold applies to every type (no per-type thresholds; KL-144).
- **Agent defaults (recorded, not invented rules):**
  - `manager_first` is a setting, on by default (the owner's "manager, then payroll"); without an approver, or when the claimant is their own approver, a claim goes straight to payroll (IMP-111 default 4).
  - Benefit types may still be created and edited while off; they cannot be claimed and are not offered to employees.
  - At or below the threshold the employee's declaration that they keep the bill still counts; a type marked "bill required" is satisfied by a declaration or an upload.
  - The claim types share the `claims` area's lock and versions; the period kind is `payroll_month`; a claim follows the version in force on the company's today when it is submitted, and keeps it.
  - Bills are read by the claimant, the approver and salary readers, not by run managers.
  - The contract's new `claim_bill` file purpose is an approved breaking change (as IMP-137's `tax_proof`), recorded in `openapi/approved-breaking-changes.txt`.

## IMP-168 and IMP-169 as built: Accessories stock (2026-12-17)

This was built to the IMP-168/169 spec in two parts: the API and database (IMP-168) and the screens (IMP-169). It follows the owner decision of 2026-12-16 (item 16; BR-AST-001): custody only; loss or damage recorded with notes and handled by HR case by case, never an automatic deduction; accessories as countable stock; consumables not tracked. The categories and the low-stock mark are provisional company settings with their source; nothing here touches payroll.

- **Database (00080):**
  - `asset_settings`, one row per company (a new company gets its own through a definer trigger on `tenants`): `low_stock_level` 2 (0 to 1,000; an accessory with this many or fewer in stock is marked low, never refused). It is the store row of the new IMP-152 area `assets` (sort 15, period kind `none`, owner `assets.manage`, screen `/assets/accessories/settings`), so a change is versioned and audited at once.
  - `accessory_categories` (name 1 to 60 characters, unique per company whatever the case, shown or hidden, never deleted), seeded Mouse, Headset and Charger for every company. Both tables carry the version trigger and the lock guard (ACB11, 409 `setting_locked`), so an org admin's lock freezes the categories and the mark but not the stock.
  - `accessory_items` (category, name unique in its category, `in_stock` 0 to 1,00,000, notes; never deleted). An invoker guard refuses a hidden category for a new accessory or a category change.
  - `accessory_assignments` (item, employee, quantity 1 to 100, issued on and by; returned on and by, outcome `returned`, `damaged` or `lost`, note; never deleted). A definer guard opens an issue unreturned, sets who issued it and takes the stock in the same statement only while enough is in stock (`UPDATE ... WHERE in_stock >= quantity`, else 23514), so concurrent issues never take it below zero; a return keeps the issue's fields, closes once (never reopened or changed again), sets who recorded it and puts the quantity back only when the outcome is `returned`. Damaged or lost needs a note (check constraint).
  - RLS: items and issues are read by all-branch asset readers and managers; an employee reads only their own issues and the items they hold. Writes need all-branch `assets.manage`, and nobody issues to or returns for themselves. Column grants limit what the application may write.
  - Audit actions `accessory.created`, `accessory.updated`, `accessory.issued`, `accessory.returned`, `accessory.settings_updated`.
- **API:**
  - `GET /accessories` (with the low-stock mark), `POST /accessories` (idempotent; 409 `name_taken`, 422 hidden category), `GET /accessories/{itemId}` (with its issues, open first), `PUT /accessories/{itemId}` (If-Match; a changed count is audited with the old and new numbers).
  - `POST /accessories/{itemId}/issue` (idempotent): a current employee, not oneself (422 `self`), not in the future or before joining, never more than in stock (409 `out_of_stock`, "Only N in stock."). The item row is locked first, so issues of one accessory are serialised; the database checks again.
  - `POST /accessory-assignments/{assignmentId}/return`: from the issue date to today; 409 `already_returned`; 422 `/note` `required` for damaged or lost.
  - `GET /me/accessories`: what the caller holds.
  - `GET /accessory-settings` (asset readers, all branches) and `PUT /accessory-settings` (`assets.manage`, all branches; If-Match, 412/428; every existing category must be sent, hidden rather than removed, 422 `/categories` `missing`; names unique; renames may swap names in one save). `PolicySettingArea` gains `assets`.
  - Devices (AST-005): `POST /assets/{assetId}/return` now needs a note when the device comes back damaged or is lost (422 `/note` `required`).
- **Screens:**
  - **Assets â€º Accessories** (`/assets/accessories`, in the menu under Operations for either asset code): the stock with category, in stock, issued and a status (In stock, Low stock, Out of stock), the low mark, Settings, and Add accessory for IT.
  - **One accessory** (`/assets/accessories/{id}`): its counts and notes, Edit or correct stock, Issue (people picker from the directory, quantity, date; checked against the stock before sending), and who holds it with each return; Record return asks what came back and, for damaged or lost, what happened. The card says loss or damage is handled by HR case by case and nothing is deducted.
  - **Assets â€º Accessories â€º Settings** (`/assets/accessories/settings`): the low-stock mark and the categories (rename, show or hide, add), with the Provisional mark, the source and the lock note; read-only under an org admin's lock and for asset readers. `assets.manage` (all branches) now also sees Admin â€º Policy settings.
  - **My assets** lists the accessories the employee holds below the devices. The device return dialog asks for a note when damaged or lost, with the same wording.
- **Deviations from the spec:** none in scope. The spec's "loss or damage recorded on asset or assignment with notes" is a required note on the return of either.
- **Agent defaults (recorded, not invented rules):**
  - The low-stock mark (2) is an agent default: the spec names stock levels but no threshold; it flags, it never refuses.
  - A return closes the whole issue (no partial returns); damaged or lost does not go back in stock; IT corrects the count if a damaged one is repaired.
  - No notifications on issue or return, and accessories are not part of exit clearance (KL-145).
  - Accessories are managed by all-branch IT only, like the device inventory (KL-95).
  - The lock covers the categories and the mark, not stock or issues (the spec: lock area `assets`, categories).
- **Codex review:** one Medium, fixed: the settings source query now filters by the company as well as relying on RLS (not exploitable: `policy_setting_versions` is under the tenant policy). No High or Low findings.

## IMP-170 and IMP-171 as built: Aadhaar last 4 digits (2026-12-17)

This was built to the IMP-170/171 spec in two parts: the API and database (IMP-170) and the screens (IMP-171). It follows the owner decision of 2026-12-16 (F6, F7; BR-DATA-002): only the last 4 digits, plus the card as a restricted document if HR needs it, with consent to a purpose notice; no Aadhaar Data Vault; deleted at exit + 1 year. The notice wording is a provisional default for the company's legal adviser to confirm. Nothing here is a compliance claim.

- **Existing full numbers:** there were none to migrate. BR-DATA-002 kept Aadhaar out of the schema from the start (00005 onward), no column, seed or fixture held a number, and the document type `aadhaar_card` was refused until now. Migration 00081 checks this before it runs: it stops if any column in `public` or `app` is named like Aadhaar or UIDAI. Test 105 asserts that the only such column afterwards is `employee_aadhaar.aadhaar_last4`, with its four-digit check. A future legacy import must take the last 4 digits only (KL-146).
- **Database (00081):**
  - `employee_aadhaar` (one row per employee): `aadhaar_last4` with the check `^[0-9]{4}$` (a 12-digit, spaced, masked or non-ASCII value is refused, never shortened; the owner is refused too), `consent_at`, `consent_notice_version`, `consent_by` (`employee` or `hr`) and `consent_recorded_by`. A definer guard stamps the consent (when, by whom, as employee or HR), refuses a notice version other than the one in force, and keeps the employee and company fixed. RLS with RESTRICTIVE policies: the employee reads and writes their own; records viewers covering the employee read it; records managers covering the employee write it. Managers, payroll, documents-only holders and other companies read nothing. Column grants limit what the application may write (never the consent fields).
  - `aadhaar_settings` (one row per company, made by a trigger on `tenants`): the notice text (40 to 4,000 characters) with the owner's default. It is the store row of the new IMP-152 area `aadhaar` (sort 16, period kind `none`, owner `employees.records.manage`, screen `/hr/employees/aadhaar`). Each change is a new notice version, audited, and an org admin's lock (ACB11, 409 `setting_locked`) stops changes. `app.aadhaar_notice()` gives the notice in force with its version.
  - The card: the document type `aadhaar_card` is now allowed. A guard lets only a holder of records management and documents management covering the employee attach one, never to their own record, and only once the employee's digits and consent are on file. The documents read policy and `app.bound_user_reads_file` show it only to holders of records (view or manage) and documents (view or manage) covering the employee, never to the employee themself.
  - `app.purge_aadhaar_after_exit(tenant)` (owner only) deletes the last 4 digits of people whose exit date is a year or more past, with a system audit per person. It is not scheduled yet; the retention job (IMP-185) will run it (KL-147).
  - The card goes with the digits (Codex): one card per employee (a partial unique index). When an employee's digits are deleted (consent withdrawn by the employee or HR, or the purge), a definer trigger deletes the card's document and file rows and queues the stored object's key in `file_object_purges` for the storage sweeper (IMP-185). Documents and files stay append-only otherwise: their delete guard (`app.reject_delete_except_aadhaar_card`) lets through only owner code naming that one file in a transaction-local setting, and `acube_app` has no DELETE grant on either.
  - Audit actions `employee.aadhaar_set`, `employee.aadhaar_removed`, `aadhaar.settings_updated` (application) and `employee.aadhaar_purged` (database). No audit detail ever holds the digits; `employee.aadhaar_set` keeps only the notice version.
- **API:**
  - `GET/PUT/DELETE /employees/{employeeId}/aadhaar` (read: records view or manage covering the employee; write: records manage covering the employee) and `GET/PUT/DELETE /me/aadhaar` (the caller's own record). The answer is `status`, `masked` ("XXXX XXXX 1234"), the consent (when, by employee or HR, the notice version, who recorded it), the notice in force and `canChange`.
  - `PUT` takes `last4`, `consent` and `noticeVersion`. Anything but 4 digits is 422 `/last4`; consent not given is 422 `/consent`; a notice version not in force is 409 `notice_changed`. `DELETE` withdraws the consent and removes the digits (404 when none are on file).
  - `GET /aadhaar-settings` (records view or manage) and `PUT /aadhaar-settings` (records manage for all branches; If-Match, 412/428). An unchanged text makes no new version. `PolicySettingArea` gains `aadhaar`, and `DocumentType` gains `aadhaar_card`.
  - Documents: `POST /me/documents` refuses `aadhaar_card` (422 `/documentType` `hr_only`). `POST /employees/{id}/documents` refuses it without records management (403), without consent on file (422 `consent_missing`) or when a card is already on file (409 `aadhaar_card_on_file`). The database checks each again.
  - The digits are not part of the employee record, the directory search, exports or notifications.
- **Screens:**
  - An **Aadhaar** card on the HR profile's Overview and on **My profile › Bank & IDs**. It shows the masked digits and who gave consent and when, with Add or Change and Remove for those who may change them. The add dialog shows the notice with its version in a scrollable, focusable region, the last 4 digits field and the consent checkbox ("I have read the notice…" for the employee; "The employee has read this notice…" for HR). A full number is refused with its own message and never shortened. A changed notice asks the person to read it again.
  - **HR › Employees › Aadhaar notice** (`/hr/employees/aadhaar`, linked from the directory for records holders): the notice text, its version, source, Provisional mark and the lock note. It is read-only under an org admin's lock and for records viewers.
  - Documents: HR's upload dialog offers "Aadhaar card" with a hint; the employee's own dialog never does.
- **Deviations from the spec:**
  - The spec suggested `employee_tax_ids` or a sibling table. A sibling table, `employee_aadhaar`, was used so the consent fields and their own row-level security stay apart from PAN.
  - The card's document and file rows are deleted with the digits. The stored object is only queued: removing it from storage is the retention job's sweeper (IMP-185; KL-147).
- **Agent defaults (recorded, not invented rules):**
  - The default notice calls giving Aadhaar voluntary, with another identity document as the alternative. This is a provisional default for the legal adviser (BR-DATA-002).
  - The employee cannot attach or read their own card (the spec: readable only by HR). Consent is withdrawn by removing the digits, which deletes the card too; a card is replaced the same way. The notice screen lives under HR › Employees, and policy area sort is 16.
  - The purpose notice is one company-wide text (no per-branch text, no languages other than English; KL-146).
- **Codex review:** two Medium findings, both fixed. (1) More than one Aadhaar card could be attached to an employee: there is now a partial unique index and a 409 `aadhaar_card_on_file`. (2) The card outlived the purge at exit + 1 year: the card's document and file rows now go with the digits, and the object is queued for the sweeper (the object removal is KL-147). There were no High or Low findings.

### IMP-191 and IMP-192: Statutory corrections (research 2026-12-17, E1 to F6; BR-PAY-001, BR-TAX-001, BR-TAX-002; PAY-009), spec

The research of 2026-12-17 (`.project/research/STATUTORY_OUTPUT_FORMATS_2026-12-17.md`) found two High and four Medium defects in the payroll engine and the statutory outputs of IMP-178. IMP-191 fixes them in the API, the database and the engine; IMP-192 in the screens and the records. Every new value is a provisional default with its source (owner decision 2026-12-12) and a versioned, lockable IMP-152 setting. Nothing here is a compliance claim; the CA confirms.

- **E1 (High): EPS eligibility, in the engine** (`statutory.PFFor`, `payrun.Compute`, `ComputeOffCycle`, the settlement). The engine charges EPS only for a PF member in the pension scheme and under the age limit; otherwise EPS wages and the EPS contribution are 0 and the whole employer 12% goes to EPF (EDLI and the admin charge unchanged).
  - **Age:** no EPS from the wage month whose first day is on or after the 58th birthday (the birthday month is still charged). Setting `eps_age_limit` (58; 50 to 70). Source: EPFO's revamped ECR circular of 26 Sep 2025, seen in secondary extracts only (S). Deferred pension (contributing past 58 by choice) is not offered (KL).
  - **Membership:** per employee, `eps_member` (true by default) with a reason when false: `joined_above_ceiling` (first joined EPF on or after the cutoff with pay above the ceiling then: EPS 1995 para 6(a) as amended by G.S.R. 609(E) of 22 Aug 2014, secondary text, S; under EPS 2026 a joiner above ₹25,000, G.S.R. 847(E) para 7(1)(iii), P), with the date of first joining EPF; or `other`. The cutoff is setting `eps_new_member_cutoff` (1 Sep 2014). The engine does not decide membership: HR records it. G.S.R. 847(E) brought into EPS from 17 Sep 2026 a non-member whose wages that day were at or below ₹25,000; payroll records such a person as in EPS (the screen says so; KL).
  - **Record:** `employee_statutory_numbers` gains the three columns (a row may hold only them); `PUT /employees/{id}/statutory-numbers` takes optional `epsMember`, `epsExclusion`, `epfFirstJoinedOn` (omitted keeps the membership); same permission as the numbers (`employees.bank.manage` in branch scope); 422 for a missing reason or date, a date before the cutoff or in the future; audited `employee.eps_membership_set` with the new values (never a number). Payroll reads only who is outside EPS, through `app.payroll_employee_eps_non_members` (all-branch run readers).
  - **Lines:** `payroll_run_lines.pf_eps_wages` and `pf_edli_wages` keep what the run charged (E3: each capped at the ceiling, never above the PF wages). A line from before 00087 has neither; the outputs and the settlement's month-paid figures then use what IMP-178 printed (EPS wages = PF wages where EPS was charged, else 0; EDLI wages = PF wages).
  - **Approved runs never change.** The figures of an approved run are its lines; a later membership or age-limit change applies to runs computed afterwards. The membership and the age limit are run inputs (`app.payroll_input_marks`), so a computed run shows its inputs changed and is recomputed before approval.
  - **Past months and arrears:** months already approved with EPS charged for a member who should have had none are not recomputed or reversed here. Payroll corrects them through EPFO's own correction or arrear process outside the product, with the CA (KL). Arrears paid later follow the membership and age in force for the run that pays them (the paying month's rules, as IMP-178's KL-154 records for arrears).
- **F1 (High): professional tax under the old regime.** Professional tax paid is deducted from salary income under the old regime (s.16(iii) of the 1961 Act; the 2025 Act's section was not read: S, CA to confirm; KL-156 updated), never under the new regime. Rule field `RegimeRule.AllowsProfessionalTax` (old true, new false) with its source. Applied in the monthly TDS projection (the year's PT: approved so far, this month's, and the months to come projected from the regular pay and the state's slabs, half-yearly states in their half-years), in the off-cycle method (the year's PT so far and projected) and the settlement's TDS (with the settlement's own PT), and in the Form 130 draft's Part C ("Less: professional tax paid (old regime)"; the new regime's draft shows it as not deductible).
- **E2 (Medium):** the ECR's NCP days are the calendar days of the month before joining and after leaving plus the loss-of-pay days (rounded as set), never above the month's days.
- **S1 (Medium):** a new output, the **ESI upload** (`POST /payroll/runs/{id}/esi-upload`, kind `esi_upload`, format `esic_mc_upload_v1`, audited `payroll_run.esi_upload_exported`): a CSV with one heading row and the six columns of the ESIC monthly contribution template (IP number, IP name, days, total monthly wages, reason code for zero working days, last working day; secondary sources), no notice line (the notice is in the name and the answer), people without an IP number left out with a warning. The nine-column file stays as the **ESI contribution register (not an upload file)** for checking, with that name and format text.
- **S2 (Medium):** ESI days are whole days, a part day rounded up, in both files.
- **F2 (Medium):** the Form 130 draft is for tax year 2026-27 onwards; an earlier year is 422 `form130_from_2026` ("Form No. 130 applies from tax year 2026-27. For an earlier year the certificate is Form 16 under the Income-tax Act 1961, which is not drafted here."). The screen offers no earlier year.
- **Lows fixed:** E3 (above); E4: no line end after the ECR's last line (secondary: no blank line at the end); P1: the PT register's due date follows setting `pt_statement_frequency` (`by_amount`, the default: quarterly where the month's tax is at or below `pt_quarterly_threshold`, ₹5,000, else monthly; `monthly`; `quarterly`), quarterly due the 20th of the month after the financial-year quarter; F6: Part C names section 123 of the 2025 Act (was 80C; secondary).
- **Lows recorded as KLs:** S3 (last working day with days paid), S4 (the full reason-code list), S5 (.xls), P2 (Form 5-A), F3 (TDS deposited and Form 138 receipts), F4 (period of employment and address), F5 (Part C order).
- **Settings:** area `statutory_outputs` is retitled "Statutory outputs and EPS rules" with a new default source naming each value's source; migration 00087 records a new version per company with the new values (effective after the last closed payroll month, as any version). A version recorded before 00087 has no PT statement keys: the PT register then uses the defaults (the law's rule; IMP-178 printed the monthly date with a quarterly note). `GET/PUT /payroll/statutory-output-settings` gain `epsAgeLimit`, `epsNewMemberCutoff`, `ptStatementFrequency`, `ptQuarterlyThreshold` (each optional on PUT: omitted keeps it); all-branch `payroll.settings.manage`; locked area 409.
- **Contract fix found while building:** the `StatutoryWarning` code enum lacked `esi_reason_needed`, which the ESI register has answered since the IMP-178 Codex fix; added.
- **Screens (IMP-192):** Statutory filings: an "ESI upload" button per run beside "ESI contribution register"; the Form 130 tax years from 2026-27; the refusal words. Settings › Statutory outputs: EPS age limit, new-member cutoff, PT statement period and threshold, with client checks matching the API. Employee › Bank & IDs: the pension scheme line and, in the edit dialog, the EPS choice with the date of first joining EPF and the G.S.R. 847(E) note.
- **Tests first:** unit (`statutory`: PFFor, EPSApplies, PT under the old regime; `payrun`: age, membership, PT projection monthly, half-yearly and off-cycle; `filings`: NCP days, EPS and EDLI wages, ESI upload, whole days, PT due dates, Form 130 PT and section 123, goldens); db test 111 (columns, checks, grants, functions, settings version, input marks); integration (EPS by membership and age through runs and the ECR, the record's rules, permissions and audit, the settings, the ESI upload, Form 130 F1 and F2); Vitest and the mock and real-API e2e.

### IMP-191 and IMP-192: as built (2026-12-17)

- **As the spec says.** The engine, the outputs, the settings, the membership record and the screens are built as in the spec above. Migration 00087 and db test 111 follow saved reports (00086, 110). Nothing here is a compliance claim. Every new value is provisional with its source, and the CA confirms.
- **Database (00087).**
  - `employee_statutory_numbers` gains `eps_member`, `eps_exclusion` and `epf_first_joined_on`, with checks: a reason only when outside EPS; `joined_above_ceiling` needs its date; a row may hold only the membership.
  - `statutory_output_settings` gains the four settings, with range checks (age 50 to 70, the period list, threshold ≥ 0).
  - `payroll_run_lines` gains `pf_eps_wages` and `pf_edli_wages` (≥ 0, ≤ `pf_wages`; insert only).
  - Two definer functions: `app.payroll_employee_eps_non_members` (all-branch run view, manage or approve) and `app.eps_new_member_cutoff` (the bound company's cutoff, so that a bank-detail manager without payroll rights can check a date).
  - `app.payroll_input_marks` is replaced. The non-members join the `tax_ids` mark, and the age limit joins the `settings` mark, outside the payroll settings row (test 111 found it missing for a company without one). Each company gets a new settings version, and the area's source names each value's source, within 00071's 300-character limit.
  - The Down section is guarded as the others are, and restores 00059's marks.
- **API.**
  - `PUT /employees/{id}/statutory-numbers` validates the membership: 422 `/epsMember` required when the other EPS fields come alone; `/epsExclusion` not_allowed or required; `/epfFirstJoinedOn` required, before_cutoff or future.
  - It audits `employee.eps_membership_set` (membership, reason and date only), apart from `employee.statutory_numbers_set` (only when the numbers change).
  - `POST /payroll/runs/{id}/esi-upload` is audited as `payroll_run.esi_upload_exported`.
  - `POST /payroll/form130-draft/{taxYear}` returns 422 `/taxYear` `form130_from_2026` for 2025 and earlier.
  - The settings GET and PUT carry the four values; on the PUT each may be omitted.
  - A run approved under an older settings version has no PT statement keys, and its PT register uses the defaults, `by_amount` and ₹5,000. So the register of a run approved before 00087 now prints the corrected due date (the law's, not a company choice).
- **Engine.**
  - EPS is charged while the member is under the age limit on the wage month's first day: the month in which the age is reached is charged in full, unless the birthday is the 1st. An unknown birth date does not stop EPS.
  - Settlement: the month's EPS and EDLI wages are kept, each capped at the PF wages (so a CHECK cannot fail), and the settlement's own PT counts in its TDS.
  - Off-cycle: the year's PT so far plus the projection; this month's regular PT counts once that run is approved (KL-164).
  - Lines approved before 00087 have null EPS and EDLI wages; the outputs and the settlement's month-paid figures fall back to what IMP-178 printed.
- **Tests moved with the rule (F1):** `TestTaxDeclarations` and `TestTaxProofsInTDS` now deduct the year's ₹1,100 professional tax under the old regime (see the test evidence).
- **Also found while building.**
  - The contract's warning enum lacked `esi_reason_needed`, which the API has returned since IMP-178's Codex fix; it is added.
  - 00087's area source was over 300 characters and is shortened.
  - The marks fault above.
- **Agent defaults** (recorded, not owner decisions):
  - the age range 50 to 70 and the threshold range ₹0 to ₹10,00,000 for the settings;
  - the membership written with the bank-detail permission, as the numbers are;
  - `other` takes an optional date;
  - the birthday month charged in full (unless the birthday is the 1st);
  - the ESI upload leaves out people without an IP number, where the register prints "Not set";
  - the screen offers the Form 130 tax years from 2026-27, up to three.
- **Not done:**
  - S3, S4, S5, P2, F3, F4 and F5 stay as KLs (KL-153, KL-155, KL-156).
  - Past months are not corrected (KL-162). Membership is not derived, and deferred pension is not offered (KL-163).
- **Codex review:** unavailable (usage limit until 11 Jan 2027). Neither the review nor the re-review ran, and no findings were assessed.

## IMP-182 and IMP-183 as built: Simple appraisals (2026-12-17)

- **As the spec says, with these details.** Migration 00088 and db test 112 follow the statutory corrections (00087, 111). No goals, OKRs or pay linkage: test 112 checks that no other database function reads an appraisal and that no other table references one.
- **Database (00088).**
  - `appraisal_settings` is the store of area `appraisals` (IMP-152; versioned, audited, lockable; screen `/hr/appraisals/settings`). The defaults are a 5-point scale (Not met, Partly met, Met, Exceeded, Far exceeded), self-review on, and 14 days each for self-reviews and ratings. Labels must be trimmed, 1 to 40 characters, with no control characters, and distinct whatever the case; a scale has 3 to 10 points.
  - `appraisal_cycles`: one per year, one open at a time (a partial unique index). A cycle copies the scale and the self-review switch when it opens, so a later settings change never alters an open or closed cycle. A closed cycle is never changed or reopened. The lock covers this table too (`lock_tables`), so a locked area stops opening, dating and closing cycles.
  - `appraisals`: one per employee per cycle, added when the cycle opens for every employee in post (not onboarding, not exited), with the reporting manager in post that day as the appraiser. The guard moves the stages in order. The employee submits the self-review once. HR covering the employee changes the appraiser before the rating. The appraiser's rating moves the appraisal to HR. HR covering the employee signs off, never their own appraisal nor one they rated.
  - `appraisal_ratings`: rating and comments. Only the appraiser writes them. A rating is a point of the cycle's scale. It is not accepted while the appraisal waits for the self-review and its due date has not passed. It never changes after the sign-off.
  - **Confidentiality in the database:**
    - An appraisal is visible to the employee, the appraiser and HR covering the employee (RLS).
    - A rating is visible to the appraiser, to the employee only once signed off, and to HR covering the employee when it is not their own (`app.bound_user_reads_appraisal_rating`).
    - Nothing is deleted.
  - The guards read the cycle `FOR SHARE`, so a change waits for a close in progress and then sees it (the reviewer's M1).
  - Permission `appraisals.manage` is sensitive and given to the hr role. The 9 audit actions carry no appraisal content. The 3 notification types (`appraisal.cycle_opened`, `appraisal.rating_due`, `appraisal.signed_off`) carry only the year. They are in-app, and sent by email only when the company sends email (IMP-172).
- **API (11 operations).**
  - `/me/appraisals` and the self-review; `/team/appraisals` and the rating.
  - `/hr/appraisal-cycles` (open with Idempotency-Key; dates and close with If-Match). Opening, dating and closing need all branches.
  - `/hr/appraisals/{id}`: an audited read, the sign-off and the appraiser. Covering is enough for these.
  - `/appraisal-settings`: all branches, If-Match.
  - The API hides the rating from the employee before the sign-off as well (a second layer).
  - Refusals: `year_taken`, `cycle_open`, `cycle_closed`, `self_review_pending`, `self_review_closed`, `already_rated`, `already_signed_off`, `not_rated`, `own_appraisal`, `own_rating`, and `setting_locked`.
- **Screens (IMP-183).**
  - Support & growth › Appraisals (`/appraisals`, everyone): tabs "My appraisal" (the stage strip, the self-review form, the rating after the sign-off) and "Team reviews" (`/appraisals/team`: the rating dialog).
  - People › Appraisals (`/hr/appraisals`, `appraisals.manage`): the cycles, opening a cycle with dates suggested by the settings; one cycle's progress, the appraisals table, the sign-off and appraiser dialog, dates and close.
  - `/hr/appraisals/settings` (all branches): the scale, the stages and the day counts, with the source, a Provisional badge and the lock.
  - Each screen has loading, empty, error, success, disabled and locked states, and is checked with axe in the component tests.
- **IMP-074, conflicts with the design (`Appraisals.dc.html`):** goals, competencies, calibration, increments, budgets and "Managers to nudge" are not built. The owner dropped goals, OKRs and pay linkage (item 23); reminders are KL-166. The menu places the employee's item in Support & growth (navigation-flows.md §4) and HR's under People, beside onboarding and exits.
- **Agent defaults** (recorded, not owner decisions):
  - the scale's labels and the day counts;
  - 3 to 10 points;
  - rating allowed without a self-review once its due date has passed;
  - the appraiser fixed after the rating;
  - branch HR may sign off and name appraisers for the people they cover, but not open, date or close cycles;
  - a cycle's period of at most two years.
- **Also found while building:**
  - the Down section dropped the cycle-open function before its trigger;
  - test 112's `\gset` names needed quoting;
  - `TestSeedDemo` counts the browser seed's new people (38);
  - `authn`'s integration tests need more than the default 10 minutes on this machine (passed in 584 s with `-timeout 20m`).
- **Review:** Codex was unavailable (usage limit until 11 Jan 2027). A Claude reviewer subagent (`ecc:code-reviewer`, read-only) reviewed instead. This is not an independent review. No Critical or High. The two Mediums are fixed:
  - **M1:** the cycle close could race a rating or sign-off. Fixed with `FOR SHARE` in both guards.
  - **M2:** test gaps. Fixed with `TestAppraisalLockBranchAndRefusals` (lock on open, dates, close and settings; branch HR; stale versions; an appraiser not assigned; `own_rating`) and the lock on an open cycle in test 112.
  - The Lows:
    - **L1** (appraiser without an account) and **L5** (the HR picker lists only covered people) are KL-167.
    - **L2** (tabs refused) is fixed.
    - **L3** (the HR list reads full appraisals) is KL-169.
    - **L4** (a lost race reports `cycle_open`): the year's constraint now gives `year_taken`. The settings are not read `FOR SHARE`, accepted as very unlikely.
    - **L6** (a no-op update bumps the version) is accepted: nothing reads the appraisal version.
  - There was no re-review after the fixes.

### IMP-193: Review fixes to IMP-191 and IMP-192 (PF ceiling per month, off-cycle PT projection), spec

A read-only Claude reviewer stood in for Codex (unavailable until 11 Jan 2027) on IMP-191/192 (e7fe815, 8636f03). It is not an independent review. Its findings, as assessed:

- **M1 (Medium, wrong money): the PF ceiling applied per run, not per member per wage month.** An off-cycle run capped its wage-class pay at the ceiling on its own, so a member already at ₹25,000 in the month's regular run was charged a second ₹3,000, ₹2,083 EPS and ₹125 EDLI, and appeared in two ECRs. Fix: every run charges EPF, EPS and EDLI only on the headroom that the month's approved runs left.
  - Engine: `statutory.PFAfter(prior, wages, on, eps)` is the month's figures on prior + wages less those on prior (never below zero). `payrun.Employee.PFWagesCharged` carries the prior into `Compute` and `ComputeOffCycle`.
  - Off-cycle: the prior is the PF wages of every approved run of the month (regular, off-cycle, settlement), this run aside.
  - Regular: the prior is the PF wages of the month's approved off-cycle runs (the same runs whose tax already counts, IMP-092). A leaver whose settlement pays the month is not in the regular run.
  - Settlement: the final month's PF is worked out on its wages plus the PF wages of the month's approved off-cycle and settlement runs, and what those runs and the monthly run charged (`Input.PFCharged`, `MonthPaid`) is taken off, figure by figure. The EPF line follows it.
  - **When the month's regular run is not approved (decision, agent default):** nothing is netted against a draft. A run counts only approved runs, whichever comes first; the next run takes the headroom left. A run computed before another run of its month is approved shows its inputs changed through the existing `earlier_pay` mark (00043, 00058, 00087), so approval is 409 `inputs_changed` until it is computed again; an approved run is not unlocked while a later run of its month is approved. So no new refusal is needed, and none is added. Refusing an off-cycle run until the regular run is approved was rejected: it would block the existing flow (an off-cycle run approved first counts in the monthly run) and would not cover a leaver, whom the regular run leaves out when the settlement pays the month.
  - Approved runs never change. Runs approved before IMP-193 keep what they charged (KL-170).
- **Found while fixing M1 (settlement):** when the EPS membership changed within the month, netting EPS and employer EPF figure by figure could take the employer's share over the month above 12% (also before IMP-193, from the monthly line). The employer's share is now netted as one total, EPS first; nothing changes when the membership did not change.
- **L1:** an off-cycle run now reads the employee's gender, so a state's women's PT table applies in its projection; and while the month's regular run is not approved its PT is projected with its salary (as `OffCycleProjection` projects the salary). `ComputeOffCycle` takes `monthPaid`. KL-164 updated.
- **L2:** tests added for the cutoff day (1 Sep 2014 accepted), PF wages at the ceiling and a paisa above it, the EPS age limit in an off-cycle run, the settlement with `EPSNotMember`, the age limit and `MonthPaid` (the less() and min() clamp, the pre-00087 fallback in `paidMonth`), and a pre-00087 line read by the ECR.
- **L3 (record only): kept as an agent default.** A branch-scoped `employees.bank.manage` holder records the EPS membership, as for the UAN (IMP-191). Why: the same permission already records the UAN, which decides who is in the ECR; requiring payroll scope would split one Bank & IDs record across two permissions. Mitigations: audited with its values (`employee.eps_membership_set`); a run input, so a computed run must be computed again before approval; maker-checker approval by a payroll approver; approved runs never change; branch scope limits whom it can reach; and it moves only the employer's 12% between EPS and EPF (the employee's share and net pay do not change).
- No migration, contract or screen change.

### IMP-193 as built: PF ceiling per month and off-cycle PT (2026-12-17)

- As specified. Files: `statutory/statutory.go` (`PFAfter`), `payrun/payrun.go` (`PFWagesCharged`), `payrun/offcycle.go` (`monthPaid`, the month's PT), `payroll/offcycle.go` (gender, the month's PF wages, the half-year's gross), `payroll/runs.go` (the month's off-cycle PF wages), `payroll/settlements.go` (`chargedPF`), `settlement/settlement.go` (`PFCharged`, the netting, the employer total, the EPF line).
- **Review of this unit:** Codex was unavailable (usage limit until 11 Jan 2027). A Claude reviewer subagent (`ecc:code-reviewer`, read-only) reviewed the diff instead; this is not an independent review. Verdict APPROVE, no Critical or High.
  - **M1 (fixed):** the off-cycle loader never read the half-year's gross, so in a half-yearly state (Chennai) the month's PT that L1 projects, and the later half-year months, were worked out from the month's pay alone. It now reads it as `computeRegular` does. Test `TestOffCycleHalfYearlyProfessionalTax` failed first (TDS ₹13,208, want nil), then passed. The matching KL-164 sentence was removed.
  - **L2 (accepted, KL-170):** `PFAfter` works out the prior's figures with this run's EPS flag; if the EPS membership or age differed in the run that charged the prior, the regular and off-cycle runs' EPS/EPF split of the headroom is approximate (wages and EDLI are exact; the settlement nets the employer total).
  - **L3 (out of scope):** `monthPaid` is company-wide (any approved regular run of the month), not per employee; unchanged from IMP-092/191.
  - There was no re-review after the fix.
- Gates: see the test evidence.

### IMP-185 and IMP-186 as built: data retention settings and the HR erasure tool (2026-12-17)

- **Scope:** the owner's decision of 2026-12-16 (item 18, amended by F7; BR-DATA-001; SEC-007, AUD-002). Migration 00089, package `privacy`, the retention job and the storage sweeper in `platform/jobs`, Admin › Settings › Data retention and People › Data erasure. Nothing is a compliance claim; what the legal adviser must confirm is KL-173.
- **Retention settings (IMP-152 area `retention`):** one row per company, a period in months (1 to 1200) per category, null = keep indefinitely, which is the default for every category. The org admin's `organization.settings.manage` for all branches; versioned, audited (`retention.settings_updated`), lockable. Seven categories may be turned on (attendance, leave requests, timesheets, help desk tickets, notifications, former employees' documents and contact details), each with the date it counts from, what it covers, a legal basis note and its source from `app.retention_categories`. Five statutory ones are shown kept with no erase option (payroll, tax, PF/ESI, exits and settlements, the audit log) and the Aadhaar rule is shown fixed (exit + 1 year, IMP-170). The months field starts empty: the screen suggests no period (agent default; the legal adviser confirms).
- **Retention job:** hourly (`RetentionInterval`), per company once a day; runs `app.purge_aadhaar_after_exit` and each category whose period has been in force for 7 days (a safety delay; the longer of the two periods applies meanwhile), limited per category, continued on the next pass. Attendance and leave are never purged in an open payroll month (KL-175) and leave never in an open leave year. Each run is recorded in `retention_runs` and audited `retention.purged` with counts only.
- **Deletion while purging:** the append-only guards let through owner code that set the transaction-local mark `app.retention_purge`, never a runtime role (a deny-list of the five runtime roles, as 00081; KL-176). `reject_delete_unless_purging` replaces `reject_delete_except_aadhaar_card`. The onboarding triggers skip a purge through `app.retention_purging()`.
- **Erasure (maker-checker):** `employees.erasure.manage` (sensitive, all branches only; HR's default use, org admin may assign). HR previews what would be erased and what is kept (counts only), asks with a reason (10 to 1000 characters; the hint asks for no more personal detail than needed); a second holder approves, which erases in the same statement, or rejects with a note; the asker may cancel. Only a former employee (exited); one pending request per person; never deleted; a decider whose own record is the subject is refused (defence-in-depth, KL-176); a request whose subject is no longer exited cannot be approved (23514). Erased: contact details (and the onboarding's personal email, replaced with `erased@erased.invalid`), the Aadhaar digits and card, personal documents, notifications, help desk tickets and the exit interview notes. Kept: identity, payroll, tax, PF/ESI, settlements, employment letters, work records, appraisals and the sign-in account (KL-174). Audited `employee.erasure_*` by the API and `employee.personal_data_erased` by the database, with counts only, never an erased value.
- **Storage sweeper:** `file_object_purges` gains attempts; the worker removes queued objects from the local adapter (`ACUBE_STORAGE_PROVIDER=local`), retried at most hourly up to 10 attempts (KL-171, KL-172). KL-147 is closed as far as built.
- **Agent defaults recorded for the adviser (KL-173):** the seven categories and their dates; the statutory list; the personal-document types erased (PAN card, bank proof and address proof included, the reviewer's L8); the legal basis texts.
- **Review of this unit:** Codex was unavailable (usage limit until 11 Jan 2027). A Claude reviewer subagent (`ecc:code-reviewer`, read-only) reviewed the staged work instead; this is not an independent review.
  - **H1 (fixed):** the sweeper was not wired into the worker's start-up; `cmd/api` now builds the worker with the storage adapter (`workerOptions`).
  - **M1 (fixed):** a decider could decide a request on their own record; the guard refuses it (db/tests/113).
  - **M2 (fixed):** a broken assertion in db/tests/113.
  - **M3 (fixed):** the onboarding's personal email was not erased; it is now, and the contact count includes it.
  - **M4 (fixed):** the purge cut-off could cross an open or missing payroll month; it is held at the first month after the first regular run with no approved or disbursed regular run.
  - **Lows:** L6 (tests strengthened), L7 (empty months field), L9 (the sweeper counts no attempt on shutdown) and L10 (reason hint) fixed; L5 (purge-mark deny-list) and L8 (personal document types) recorded (KL-176, KL-173).
  - **Re-review (the same kind of Claude reviewer, read-only, files only; not independent):** APPROVE, no Critical, High or Medium; every fix confirmed. Low 1 (the upload providers' comment had moved onto `workerOptions`) fixed; Low 2 (an erased onboarding's version and timestamp do not change, as its triggers are skipped) accepted: the person has left and the onboarding is final.
- **Found while running the gates:** `erasure_counts` read `appraisals`, which db/tests/112 forbids (no other function reads appraisals); the work-records count no longer includes appraisals and the preview says they stay. `db/scripts/check-permission-codes.mjs` failed on `appraisals.manage` (seeded sensitive by 00088, missing from the script's list since IMP-182); added.
- Gates: see the test evidence.

### IMP-187 and IMP-188 as built: EPF wage ceiling from 17 Sep 2026 and the split month (2026-12-17)

- **Scope:** the IMP-187/188 spec (BR-PAY-001; PAY-009). The ceiling's source is S.O. 5109(E) (primary); the values are provisional, CA to confirm; nothing is a compliance claim. Migration 00090, the statutory engine, the payroll handlers, the contract, the run line and Payroll › Settings › Statutory outputs.
- **Split month (engine):** a month in which a PF ceiling version starts is split by calendar days (`PFMonth`, `PFPart`): each part's wages are min(wages, ceiling) × its days ÷ the month's days, rounded half up to the paisa, and summed. EPS and EDLI follow the split; contributions are on the sum at the month-end version's rates; EPS 8.33% rounded to the rupee. ₹20,000 in September 2026 gives ₹17,333.33; ₹30,000 gives ₹19,666.67. A month with no version start is unchanged. The same applies to any version date, including a company's own.
- **Government EPS base:** `PFRule.GovtEPSCeiling` ₹15,000 in both versions; the run line stores `pf_eps_govt_wages` (the 1.16% base) and the ECR totals add `epsGovtWages`. Display and reconciliation only; never charged. Lines stored before 00090 have none; readers work it out from the coded rules (KL-178).
- **Headroom across a month's runs (IMP-193 kept):** `PFAfterParts` and `UncappedPFWages` find the raw wages already charged so an off-cycle run or a settlement charges only the split headroom left. The settlement nets an off-cycle run after the regular run (the review's Medium, below).
- **eps_enrol flag:** raised on a run line for a member outside EPS whose PF wages are at or below the new ceiling in the month the ceiling rises (`CeilingRise`; G.S.R. 847(E)); for HR to act on. No higher-wage or joint-option flag exists, so "unchanged" means none (KL-179).
- **Setting (IMP-152 area `statutory_outputs`):** `pf_wage_ceiling` (default ₹25,000, whole rupees ₹1,000 to ₹5,00,000, an agent default) and `pf_wage_ceiling_from` (default 2026-09-17, on or after 2025-11-21), read through `app.pf_wage_ceiling()`; versioned, audited (the existing settings audit with the two values), lockable; the input fingerprint gains a ceiling mark. A change that would alter the ceiling of an approved regular month is refused (422 `closed_period`; `SamePFCeilingThrough`); approved months never change. `WithPFCeiling` adds the company version to the coded ones (KL-178).
- **Run line and screens (IMP-188):** `GET` run line returns `pfWages` (EPF, EPS, EDLI, the government base, and the parts with dates and ceilings); the line detail shows a "PF wages" table with the note "Provisional: CA to confirm."; the settings screen has a "PF wage ceiling" fieldset; the last ECR shows the government base for reconciliation. Flag words for `eps_enrol` ("Enrol in EPS?") and `loan_short` ("Loan not fully recovered").
- **Found while building:** the run-line flags check rejected `loan_short`, which IMP-108 produces; 00090 adds it with `eps_enrol`. The statutory outputs area's source now cites G.S.R. 609(E) again (db/tests/111 requires it) with S.O. 5109(E), within the 300-character limit.
- **Review of this unit:** Codex was unavailable (usage limit until 11 Jan 2027). A Claude reviewer subagent (`ecc:code-reviewer`, read-only) reviewed the staged work instead; this is not an independent review. No Critical or High.
  - **Medium (fixed, R-187-1):** a settlement in a split month after the regular run and an off-cycle run under-charged PF. Test `TestSettlementNetsOffCycleHeadroomAfterTheMonthlyRun` failed first (₹1,337.78, want ₹2,333.33), then passed.
  - **L2 (fixed, R-187-2):** `WithPFCeiling` ignored a later differing version. `TestWithPFCeilingEqualToAnEarlierVersion` failed first (25000, want 15000), then passed.
  - **L3, L4, L5 (accepted):** KL-178, KL-177, KL-178.
  - There was no re-review after the fixes.
- Gates: see the test evidence.

### IMP-184 as built: the real-API suite in one run (KL-115, KL-113) (2026-12-17)

**Causes found:**
- **Sign-in limit.** The API allows 10 sign-ins per identifier in 15 minutes (`ratelimit.SignInPerIdentifier`). Each browser project works in one company, and one run signed in per company as:
  - the shared administrator (`orgadmin@`) 18 times;
  - Hema HR (`hr@`) 10 times, plus the seed's own sign-in;
  - Asha/Bala 12 times, 5 of them in the security journey.
- **Session count.** `security.spec.ts` counted the sessions that other journeys left for Asha/Bala.
- **Payroll order (KL-113).** `salary-template`, `settlements` and `statutory-filings` need what `payroll.spec.ts` saves. `payroll.spec.ts` checks first that nothing is saved.
- **Server time limit.** The test API stops after 30 minutes by default (`apitest.ServeConfig`), and a whole run takes 20 to 24 minutes on this machine.
- **Test budgets.** Long journeys still on Playwright's 30-second test budget timed out on the slower desktop project. Every step took about 2.5 seconds under whole-suite load, with nothing stalled.
- **A race.** `salary-template.spec.ts` counted the components table before it had loaded, so it added a second BASIC.

**Changes:**
- **Seed.** `apitest.seedBrowserOwnAccounts` gives the older journeys accounts of their own in each company. Each holds only its journeys' codes:

  | Account | Codes | Journeys |
  | --- | --- | --- |
  | `structure@` "Omar Structure" | `OrgAdminCodes` | organisation |
  | `settings@` "Sita Settings" | `OrgAdminCodes` | email sending, integrations, policy settings, approval settings |
  | `projects@` "Pranav Projects" | project, audit and directory | projects, audit log |
  | `records@` "Rekha Records" | employee admin and structure view | employees |
  | `docs@` "Dina Documents" | directory, records view, documents | documents, Aadhaar |
  | `news@` "Nisha News" | announcements, directory, structure view | announcements |
  | `sec@` "Sami Security" | the Employee role, no employee record | security |

  None of them holds `leave.manage` or `approvals.decide`. Each is created after the administrator, so the "first holder by user ID" approver rules still pick the administrator.
- **Sign-ins per identifier and company, by count:** administrator 8, Hema 7 plus the seed's 1, Asha/Bala 7, Devi 7, Pooja 6. All are under 10.
- **Config.** `playwright.real-api.config.ts` has three projects per browser:
  - `<browser>`: every other journey;
  - `<browser>-payroll`: `payroll.spec.ts`;
  - `<browser>-after-payroll`: the three journeys that need payroll, with `dependencies` on the payroll project.

  The order is enforced. A file filter naming `settlements.spec.ts` alone also runs payroll first, as `--list` shows. Project names keep the browser's name first, which the journeys read.
- **Server time limit.** `ACUBE_E2E_TTL` is passed as `3h` (overridable). The teardown still stops the server.
- **Budgets and waits.** No assertion was removed or loosened.
  - `test.setTimeout(120_000)`, as the other long journeys have, on: the organisation structure and holiday journeys, both Google journeys, the invitation journey, the first auth journey and the first security journey.
  - 15-second waits on the platform journey's three write results.
  - The salary-template helper waits for the table before counting.
- **Expected actor.** The activity journey's expected actor is now "Pranav Projects", the account that made the change.

**Deviation from the spec:** the spec asked every journey to sign out at the end. They do not. Only the security journey counts sessions, and it now has a person no other journey uses, so adding sign-outs to about 40 journeys would add steps without fixing anything.

**Review:** Codex was unavailable (usage limit until 11 Jan 2027). A Claude `ecc:code-reviewer` subagent reviewed the change read-only; this is not an independent review. It could not run `git diff`, so it read the current files.
- No Critical or High.
- **Medium (accepted):** the sign-in headroom on `orgadmin@` and `hr@`. By count they are at 8 of 10. No full run hit "Too many attempts". If later journeys add sign-ins to these accounts, give them accounts of their own.
- **Low (accepted):** a payroll failure skips the after-payroll journeys. That is intended by `dependencies`.
### IMP-198 and IMP-199: Security requests for role grants (KL-75; design 04-04; v16 11.7, r5 F.2), spec

**Why:** a grant that needs a second approval (Triggers A to C) returns 202 and a pending `role_grant_requests` row, but nothing in the API or the app lists it or decides it. The person never gets the access. The database already holds the whole rule set: `admin_approve_role_grant` (approver rules, version binding, invalidation, audit, notifications), `admin_reject_role_grant` (reason 1–500) and `admin_cancel_role_grant` (requester only). This unit adds the reads, the contract and the screen. No rule is invented, and no permission code, notification type or audit action is added.

**IMP-198, database and API.**
- Migration 00091: `app.list_role_grant_requests(p_status text)`, SECURITY DEFINER, for the bound session's company only. It needs use of `access.roles.assign`, otherwise ACB04. `p_status` is `pending` or NULL for all. It returns per row the request with:
  - the role's name, the recorded version and the version now;
  - the target's display name and email, and the requester's display name, from `users`;
  - the branch names in the request;
  - the triggers, status, decider, decided time, rejection reason and invalidation cause;
  - three viewer facts computed in the database:
    - `may_decide`: `current_user_may_decide_grant` and not `is_restricted`, for the viewer's own session;
    - `may_cancel`: the viewer is the requester and the request is pending;
    - `viewer_role`: one of `requester`, `target` or `other`.
  - Newest first; at most 200 rows (the list is not paged; the volume is small).
  - It writes nothing. The UI shows only what these facts allow, and the decide functions check everything again (design rule 0.1).
- Contract (tag Access):
  - `GET /role-grant-requests?status=pending|all` (default `pending`) → `{ data: RoleGrantRequest[] }`.
  - `POST /role-grant-requests/{requestId}/approve` with body `{ roleVersion }`.
  - `POST /role-grant-requests/{requestId}/reject` with body `{ reason }` (1–500 characters).
  - `POST /role-grant-requests/{requestId}/cancel`.
  - Each POST answers 200 with the request as it now stands; a request invalidated by approval answers 200 with `status: invalidated` and its cause.
  - Errors: 409 with code `already_decided`, `request_invalidated` or `no_change`; 412 `stale` for a role version that no longer matches (ACB06); 403 for recorded refusals (`approver_ineligible`, `restricted_actor`, through the existing refusal mapping); 404 for an absent or foreign request, or a caller without the permission (ACB04, generic); 401 for a session without two-step where the database demands it (`current_session_verified`, inside `may_decide`).
  - Idempotency follows the existing access writes.
- Go: `internal/access` handlers `ListRoleGrantRequests`, `ApproveRoleGrantRequest`, `RejectRoleGrantRequest`, `CancelRoleGrantRequest`.
- Tests (RED first):
  - a database test: the list, its permission and the viewer facts, and tenant isolation;
  - Go integration tests: the gated grant through to approval, giving the person the role; reject with a reason; cancel by the requester only; the requester and the target cannot approve (403 `approver_ineligible`); a stale version answers 412; a role changed after the request becomes invalidated; already decided answers 409; another company's request answers 404.

**IMP-199, the screen** (Admin › Users & roles, a third tab "Security requests" with the pending count):
- **Filter:** Pending or All.
- **Table:** request ("Grant <role>", branches and version, "sensitive" when Trigger B or C), for (name), requested by, requested (date and time, no wrap), and status pill (amber Pending, red Rejected, neutral Cancelled, Invalidated and Approved).
- **Detail sheet**, in the states of 04-04:
  - "You may approve": Approve, plus Reject with a required reason and an "n / 500" counter;
  - "You requested it": Cancel request;
  - "You are the person concerned": no actions;
  - "You can't approve security requests": for a viewer who is neither requester nor target and has `may_decide` false;
  - Invalidated: its cause in words, for example "Role changed from version n to m after this request".
  - Answers: "This request was already decided" on 409, with a refresh; "Approval binds role version n" is shown.
- **Grant dialog:** after a 202, the success message names the Security requests tab.
- No optimistic UI: each action shows "Saving…" until the server answers.
- Tests: unit tests and axe on the tab, the sheet's states and the reject dialog. The real-API journey: a gated grant by one org admin, approved by a second, all-branch, two-step org admin, after which the person's access shows the role.

**Not in this unit (KL-75 stays partly open):**
- Re-enable and other account-action requests (`admin_*_account_action`), which carry KL-21's rule that the target of a pending containment request must not list it.
- Role-change requests from role editing.
- The "Signed in now" tab.

### IMP-198 and IMP-199 as built: Security requests for role grants (2026-12-18)

- Migration 00091 `app.list_role_grant_requests` as specified (catalogue 529 to 530, fingerprint `530 3afffc219e1149048f8ff993cdd70e48`).
- **Deviations from the spec:**
  - The decision POSTs answer **204**, not 200 with the request; the screen reloads the list. Reading one request back would need a second read function, since the list is capped at 200.
  - An approval that invalidates the request answers **409 `invalidated`** (committed), through the existing outcome mapping, not 200.
  - The tab label has no pending count: the count would need a read on every page load of Users & roles. The tab shows the count in its list.
  - The real-API journey and a demo request move to IMP-200: they need a second seeded administrator with an authenticator.
- Words: `approver_ineligible` added to the access refusals; the grant dialog's 202 message now names the Security requests tab.

### IMP-200: Security requests in the browser seed, the demo and a real-API journey (follow-up to IMP-198/199), spec

- **Seed helper:** `apitest.(*Env).TenantTOTP(userID, base32)` gives a tenant user a confirmed authenticator with a fixed key, sealed as the app seals it (`identity.TOTPSecretContext`). It is used only in seeds, like the platform demo's `PlatformDemoTOTP`.
- **Browser seed (`SeedBrowser`):** per company, two organisation administrators with authenticators, `secadmin1@` and `secadmin2@` (fixed fictional keys, distinct per account), each with the real `org_admin` role. They have accounts of their own, which keeps each identifier under the sign-in limit (IMP-184).
- **Real-API journey `e2e/real-api/security-requests.spec.ts`:**
  1. `secadmin1` signs in with the authenticator and grants HR to the colleague, `chitra@`. The answer is "Request sent for approval … under Security requests".
  2. In Security requests, `secadmin1` sees "You requested this", with Cancel and without Approve.
  3. `secadmin2` signs in in a second browser context, opens the request and approves it.
  4. The list empties, and the colleague's access shows HR.
  - Each project works in its own company, as the other access journeys do.
- **Demo (`SeedDemo`):** Acubetech gets a second organisation administrator, Kavitha Rao (`kavitha.rao@acubetech.example`, fixed demo key in the guide), and a pending request by the company owner. That request grants HR to an employee who has an account, so the tester can approve or reject it in Security requests. `docs/demo/DEMO_GUIDE.md` and `LOCAL_DEMO.md` say how.
- Synthetic data only.

### IMP-201: the employee's sign-in account status (KL-84), as built

- **Contract (additive):** `Employee.signInStatus` is one of `none`, `invited`, `active` or `disabled`. It is read from the linked account's `users.status`, and is `none` when no account is linked. `hasSignIn` stays as it is.
- **Profile:** a line under the position reads "No sign-in yet", "Invitation sent, not accepted yet", "Signs in" or "Sign-in disabled". Send invitation is offered only for `none` and Resend invitation only for `invited`. A disabled account is re-enabled in Users & roles, not by inviting again.

### IMP-216 to IMP-218: Signed in now, account-action requests and role editing (KL-75), as built

- **IMP-216, Signed in now.**
  - `sessions` stays own-rows for `acube_app`. Live sessions are read through the definer `app.list_live_sessions` (00096): users.view, with the same scope as the user list.
  - "Sign out" for a person is the existing `DELETE /users/{userId}/sessions`, which ends every session of theirs.
  - The design's network column and "Sign everyone out" are left out: no network data is kept and there is no such operation.
- **IMP-217, account-action requests.**
  - The list is the definer `app.list_account_action_requests` (00097), for users.manage within the user scope.
  - U-18 Option B: the target of a pending containment request never sees it (KL-21 resolved).
  - Approval sends back `targetState`, the stored digest in base64, so a changed account answers 412 or invalidates the request, as v16 11.16 has it.
- **IMP-218, role editing (RBAC-003, v16 11.12, built in D4).**
  - `PUT /roles/{roleId}/permissions` replaces a role's set, bound to its version. A gated change (Triggers A to C) becomes a role-change request; anything else applies at once.
  - The list is the definer `app.list_role_change_requests` (00098), for access.roles.assign and company-wide.
  - Approval binds the base version.
  - **Decision (owner autonomy, recorded):** the standard roles (`is_system`) may be edited. RBAC-002 makes them the company's only roles, since custom roles are a later decision (ADR-008), and RBAC-003 asks that org admins "see and adjust" the matrix. The design's "System role · can't be edited" would leave nothing editable.
  - Every safety rule stays in the database: a holder may not edit their own role, D-12 all-branch scope, may-assign coverage, the last administrator, and the recovery restriction.
  - Not built: creating custom roles (ADR-008).

### IMP-219 and IMP-220: role holder counts, and bank account changes (KL-78, KL-83), as built

- **IMP-219.**
  - `Role.holders` counts the accounts that hold the role, in any branch, without disabled accounts. It is read by the roles list for `access.roles.view`.
  - It is shown in the Roles list as the design's people count.
- **IMP-220.**
  - **Operations:** `POST /employees/{employeeId}/bank-accounts/{accountId}/primary`, `/verify` and `/close` (with `{reason}`), each 204. Refusals:
    - 403 `own_record`;
    - 404 for an account of another employee or outside scope;
    - 409 `already_primary`, `already_verified`, `account_closed` or `primary_account`;
    - 422 when the reason is missing.
  - **00099:**
    - adds `verified_by`, `closed_at`, `closed_by` and `close_reason`;
    - checks that a closed account is never primary and has a reason;
    - adds a guard trigger with the same rules for any bound writer. Nobody bound writes their own record's accounts; a closed account is final; verification is set once; the recorded actor is the current user.
  - **A security change to the existing add operation:** HR can no longer add an account to their own record. Before, HR could add a primary account to their own record and redirect their own salary.
  - **Web:**
    - Bank & IDs has Make primary, Mark verified and Close (with a reason), each confirmed in a dialog. Closed accounts show "Closed" and the reason, in HR's list and in the employee's own.
    - The buttons' accessible names start with their visible text ("Make primary: account ending 5544"), as axe's label-content-name-mismatch rule requires.
- **Fixed on the way:**
  - The IMP-218 contract named the approve operation's audit `role_change.approved`, but the database writes `role_change.applied`. `check-audit-actions.mjs` caught it. It ran only in CI, which has never run here, so it is now part of `openapi/scripts/check.sh`.
  - The other CI-only checks (`check-queries`, `check-permission-codes`, `check-sqlc`, `go vet` with and without the integration tag) were run locally and pass.

### IMP-221 and IMP-222: the team week strip and holidays as a calendar file, as built

- **IMP-221 (KL-99):**
  - The 2026-12-12 export draws "Who's away this week" (Leave.dc.html L1337-1340), not a month grid. It is built on Team leave above the lists.
  - The days are Monday to Friday as drawn, or the coming week on a Saturday or Sunday.
  - A dot means approved leave or approved work from home; pending requests stay in the lists only.
  - The loaded window starts at the week's Monday when that is earlier than today.
- **IMP-222 (PORT-003):**
  - "Add to calendar" on My holidays builds an RFC 5545 file in the browser from `GET /me/holidays`, so no new endpoint is needed: that list is already only the published holidays of the employee's branch and the company calendar.
  - Each holiday is an all-day, transparent (free) event with a stable UID from its ID, so importing the file again updates events rather than duplicating them.
  - The file name is `Holidays_<year>.ics`; the design adds the branch, which the list doesn't carry.

### IMP-223: correct or remove a draft calendar's holiday (KL-71, HR-015)

- `PUT` and `DELETE /holiday-calendars/{calendarId}/holidays/{holidayId}` change a holiday while its calendar is a draft, and answer with the calendar, as adding does.
- The rules are those of adding:
  - the date stays in the calendar's year (422 `wrong_year`);
  - one holiday per date (409 `date_taken`);
  - a published calendar takes no change (409 `calendar_published`);
  - the calendar is locked first, so a publish cannot slip in between.
- Row-level security already limited holiday writes to drafts and to holders of `holidays.calendar.manage`. Migration 00100 only adds the audit names `holiday.changed` and `holiday.removed`.
- On the HR editor, each draft row has Edit and Remove; on a phone the words are hidden and the accessible name keeps the holiday's name. Remove asks first, with the date in words, in the danger style. A published calendar's rows have neither.
- Not built, still in KL-71: holiday types, optional holidays and tentative dates need the owner's policy; copying last year's holidays is left out because lunar festival dates move every year, so a copied date would be wrong.

### IMP-224: Sign everyone out (KL-75; design 04-04)

- The 2026-12-12 export's "Signed in now" has "Sign everyone out", with the toast "Everyone was signed out. Including you. Use this after a security incident." It is built as `POST /live-sessions/sign-out-all` over `app.admin_revoke_all_sessions()` (migration 00101).
- The design says nothing about who may use it or whom it reaches. Under the owner's autonomy directive, the security-first default is applied and recorded here (the candidate's security decisions win over the export):
  - **Who:** only a holder of `users.manage` for all branches (42501 otherwise). A branch-scoped holder still signs people out one by one, so their reach never grows through the bulk action.
  - **Whom:** each other person under exactly the rules of signing one person out. The caller must dominate them and not be restricted towards them. Anyone else (for example a company owner holding more access) keeps their sessions, and is skipped and counted. One person's refusal does not stop the rest.
  - **Which sessions:** live ones only (not revoked, not past their idle or absolute expiry), as "Signed in now" shows them.
  - **The caller:** signed out last, the current session included, as the design says.
  - **Audit and notices:** `user.sessions_revoked` per person (as signing one out writes), then `user.all_sessions_revoked` on the caller with the two counts. Admins are notified once.
- **Refusal rows:** signing one person out records a refused attempt as `security.action_refused`. The bulk action does not write one per skipped person: it is not an attempt on them, and the summary row carries the count.
- **Screen:** the button sits beside Refresh, only for an all-branch holder. It asks first, in the danger style, saying it includes you. Afterwards the panel shows the counts and a "Sign in again" link, rather than redirecting, so the administrator can read what happened.
- **Tests:** database test 123 (RED before 00101); Go `TestSignEveryoneOut`; vitest `live-sessions.test.tsx` (RED first); and a mock e2e dialog check.

### IMP-225: scope checks once per statement (NFR-004 performance pass)

- **The measurement:** `apps/api/internal/perf` (build tags `integration perf`) seeds the demo, then adds production-like volume: 1,000 more people, 3,000 leave requests, 3,000 attendance corrections, 20,000 timesheet weeks and 100,000 audit events. It times 30 operations through the whole API stack in process: routing, authentication, the rate limiter, tenant binding, row-level security and PostgreSQL. Each runs as the demo person who would use it, plus a branch-scoped HR holder. It checks NFR-04b: reads at most 300 ms and writes at most 500 ms at p95; reports and exports are measured but not held to the target.
- **What it found:** HR lists were over target, because each select policy and list filter called its per-row scope functions for every row before the page's `LIMIT`:
  - for an all-branch holder: leave requests p95 1,137 ms, team leave 801 ms, attendance corrections 1,145 ms, timesheet weeks 7,476 ms;
  - for a branch-scoped holder: 963 ms, 966 ms and 4,950 ms.
- **The fix (migration 00102), with no access change:**
  - Three set functions, each evaluated once per statement and hashed: `app.bound_user_employees()` (equal to `bound_user_is_employee`), `app.bound_user_reports()` (equal to `bound_user_manages_employee`) and `app.bound_user_covered_employees(code)` (equal to `bound_user_covers_employee`).
  - In eighteen select policies each per-row call is replaced by membership in the equal set. The 18 are every select policy whose cover checks are top-level `OR` disjuncts. `exit_clearance_items` and `exit_interviews` nest theirs inside `EXISTS` and are unchanged.
  - Each of the 18 also first tests `(SELECT app.bound_user_all_scope(code))`, once per statement. An all-branch holder already passes the cover check for every employee of the company, and every row's employee is in the company (composite foreign key). So it implies an existing disjunct. For `exit_cases` only `exits.manage` gets the check, because its clearance codes sit under `confirmed_at IS NOT NULL`.
  - The Go list filters for leave, attendance corrections and timesheets use the same sets and checks.
- **Proof:** database test 124.
  - The four visibility cases (all-branch HR, branch HR, manager with past, current and future reports, employee) passed before 00102 and pass after it.
  - Each set equals its function for every employee, for each kind of user, and for codes held and not held.
  - Every changed table ties its employee to the same company by a composite foreign key.
  - Mutation runs fail as they should: a table without that key, and a set that treats a branch grant as all-branch.
- **After:** all-branch lists take 6 to 40 ms at p95, branch-scoped ones 31 to 51 ms; every operation measured is within target. The leave report takes about 0.75 s and the headcount report about 0.27 s (reports are measured, not held to the target).
- **Review:** Codex is unavailable until 11 Jan 2027, so a read-only database review subagent checked it. It confirmed:
  - each set equals its function (unbound session, other tenant, no current position, overlapping positions under the exclusion constraint, two-step rule);
  - the all-branch disjunct is sound;
  - the Down section restores the 18 original quals token for token;
  - the definer functions are revoked from PUBLIC and `acube_platform`.
- **Test gaps the review found, all closed in test 124:**
  - a privileged user whose session has not passed two-step (a mutation that skips the permission check fails);
  - an employee with no current position;
  - an unbound session;
  - the once-per-statement subquery form in each restrictive policy, with `exits.manage` checked by name;
  - foreign keys that are validated and immediate, on NOT NULL columns.
- **Page experience (NFR-04a):** `apps/web/e2e/perf-vitals.spec.ts` measures LCP, CLS and INP on the dashboard, the directory, team leave and my holidays.
  - CLS is the largest session window, as the web-vitals library defines it; the spec also logs each shift's source elements.
  - It found the mobile dashboard at CLS 0.126 to 0.147, over target. The hero's tile placeholders were 24 px shorter than the tiles, and the role line grew to two lines.
  - Two fixes, each RED first in `dashboard.test.tsx`: the placeholders now use the tile's box and line heights, and on a phone the role line reserves two lines when the user has an employee record.
  - After the fixes, every page and size is within target (CLS at most 0.065).
  - Results: `docs/testing/PERFORMANCE_REPORT.md`.

### IMP-226: a closed payroll month computes with the settings it closed under (KL-121)

- **The defect:** an off-cycle run in a closed month read the payroll settings as they are now. With the company's default tax regime changed after November closed, recomputing November's ₹10,00,000 bonus moved its TDS from ₹2,85,000 to ₹2,89,780. The Go test showed this before the fix.
- **Why not "the version on the month's last day":** a version's effective date is `greatest(today, closed_through + 1)`, so versions saved just before and just after a close can carry the same date.
- **The rule, following 00085's pattern for statutory outputs:** each run records, at approval, the payroll settings version then in force (`payroll_runs.payroll_settings_version`, set by the database only). A computation for a closed month uses the payroll and statutory-output settings recorded on the monthly run that closed it: the earliest approved or paid regular run of that month or later. While the month is open, the current settings apply as before, so open-month behaviour is unchanged.
- **Code:** migration 00103 (column, trigger, `app.payroll_settings_for_period`, for all-branch run makers). `loadSettings` takes the month, and so do its callers: computation, settlements, and the tax-certificate draft's default regime, read for the tax year's last day.
- **Tests:**
  - Go `TestClosedMonthUsesItsSettings`, red first: both recomputing and a new run in November keep the TDS.
  - Database test 125, red first, covers:
    - the recording at approval, and that the app cannot write the column;
    - open and closed months, including an earlier month closed by a later run;
    - other roles and other companies get nothing;
    - a run from before 00103 uses the version saved by its approval.
- **Still open (KL-121):**
  - salary component definitions are read as they are now;
  - a user-chosen future date;
  - period locks other than the payroll month;
  - the lock notice on the owning screens.

### IMP-227: an approved correction sends a confirmed loss-of-pay day back to HR (KL-127)

- **The defect:** when HR confirmed an "Absent?" or half-day flag as loss of pay and a correction for that day was approved later, payroll kept counting the day. HR had to notice and re-decide by hand.
- **Decision (recommended default, owner autonomy directive of 2026-12-13):** this mirrors the existing rule that approved leave or work from home stops a confirmed flag counting. A database trigger on `attendance_corrections` (migration 00104) fires when a correction becomes approved. It returns a `confirmed_lop` flag on the same person's same day to `open` and clears the decision, so payroll stops counting it as it does any open flag. The trigger audits this as `attendance_flag.reopened`: `system` with no bound user, otherwise the approver. HR's next list brings the day up to date: the flag is removed if the corrected day no longer qualifies, and kept for a new decision if it still does.
- **Left alone:**
  - a dismissed flag;
  - other days' flags and other people's flags;
  - any flag in an approved payroll month. It is frozen; the correction stands and the approved payroll is unchanged.
- **Tests:**
  - Go `TestCorrectionReopensConfirmedFlag`, red first: one day's loss of pay goes to none after the correction. An already computed run is refused approval with `leave_changed` until recomputed, and the flag disappears from HR's list.
  - Database test 126, red first: only the right flag reopens, and it is audited.
- **Still open (KL-127):** a dismissed flag whose day later qualifies as the other kind is not raised again, and the `leave_changed` wording speaks of leave only.

### IMP-228: password-reset requests take the same time (KL-56)

- **The issue:** a reset request for an existing account issued a token, queued an email and wrote an audit row; an unknown identifier did none of it. The response was always 202 with no body, but the time taken could hint that an account exists.
- **The fix:** every reset request is answered no sooner than `authn.ResetResponseFloor` (300 ms) after it arrives, or sooner if the client goes away. The database work takes a few milliseconds, well inside the floor. A queue was the alternative, but it would add a worker path for little gain.
- **Test:** `TestPasswordResetTakesTheSameTime`, red first: known and unknown identifiers both take at least the floor, and the floor stays at least 200 ms. The existing reset and limit tests still pass.

## IMP-229 — Z-08: the administrator safeguard edge rules (owner decision D-07, 2026-12-20); DECIDED, with DEFAULTS and INTERPRETATIONS as marked

Migration 00111. D-07 settles U-2, U-3, U-13 and U-17, and the open defaults of IMP-004, IMP-012, IMP-019, IMP-021, IMP-023 and IMP-024. Rules 1, 2 and 6 confirm what is built.

1. **Refusal notices (rule 1, KL-7):** as built (U-17 option B). DECIDED.
2. **Grant approval notices (rule 2, KL-8):** the union of the requester, the target and the other admins (IMP-012). DECIDED.
3. **Holders at approval (rule 3, KL-9):** `holders_now` counts distinct people with any grant of the role, whatever their account status, the same count as `affected_user_count` when filed. It is computed each time the list is read, and `role_change.applied` adds `affected_user_count` at approval. INTERPRETATION: "re-evaluated at approval" means the approver sees the live count and the decision records it.
4. **First-admin notice (rule 4, KL-12, U-13):** it is queued at company creation too, not only on a re-issue, so the first admin receives it with the invitation. The text: the company is ready; set the password from the separate invitation; sign in at the portal's `/sign-in`; set up two-step verification; invite a second administrator; the email holds no password or sign-in link of its own. A re-issue adds that earlier links no longer work. The outbox payload names which (`company_ready` or `first_admin_invitation_reissued`); any other value is a permanent failure. Wording DEFAULT.
5. **Cancelling a fulfilled second-admin request (rule 5, KL-13):** the same function, `admin_cancel_second_admin_request`, under the same conditions (the sole active admin, two-step verified). It writes `second_admin.cancelled` (the user) and voids the request with the new cause `cancelled`. The void revokes the invitation, deletes the seeded grant (`user.role_revoked`, reason `cancelled`), voids the bootstrap authorization and tells the requester. A request stays `void`, not `cancelled`, because the table ties `cancelled` to never fulfilled. After acceptance the request is `completed`, and access is removed the normal way. INTERPRETATION.
6. **Expired invitation kept (rule 6, KL-14):** as built (IMP-019). DECIDED.
7. **Platform log (rule 7, KL-15, U-2, U-3):** an AFTER trigger on `second_admin_requests` writes `platform.second_admin_requested`, `_cancelled`, `_expired`, `_completed` and `_voided`, with no platform user, the company as the target and `{request_id}` only. Fulfilment keeps its own row with the platform administrator. The five names are database-only (`check-audit-actions.mjs`). DEFAULT names.
8. **Account changed (rule 8, KL-17):** checked at approval, like the other four causes. A target whose account digest (status, email, authenticator, Google link) differs from the one bound at filing invalidates the request with cause `account_changed` (`409 invalidated`, committed), and the requester gets `security.approval_decided`. The trigger's ACB04 stays as a backstop. INTERPRETATION: "automatically" means no administrator has to reject it. A request no one tries to approve stays pending until rejected, cancelled or invalidated by another cause.
9. **Containment and clearance (rule 9, KL-22):** filing (`start_containment`) and approval answer the conflict `clearance_pending` and change nothing. Through the API that is `409 clearance_pending`, titled "A security check is in progress for this account". Once a containment is approved, the target gets the new mandatory notice `security.account_contained` ("A security action was taken on your sign-in", by email too). It is sent before the action, because a disabled account receives no notification. The request's own audit row stays hidden from the target (IMP-023), so nothing shows while it is pending. INTERPRETATION: "the target's security activity" is the person's notifications, as they have no audit view of their own.
10. **Superseded clearance (rule 10, KL-23):** the new status `superseded` and event `clearance.superseded` (`{attempt_id}`). DEFAULT event name.
11. **KL-16:** `app.second_admin_expiry_purge(limit)`, for `acube_worker` only, joins the worker's 15-minute maintenance purge. It takes each company with an expired open request, or a fulfilled one whose invitation lapsed, locks it and runs `expire_second_admin_requests`.
12. **KL-20:** the contract's problem `code` is a pattern, so no enum change was needed. `no_eligible_approver` has words in the API and the web.

## IMP-230 — Z-09a: the export job and the audit-log export (owner decision D-08, 2026-12-20); DECIDED, with DEFAULTS as marked

Migration 00112. Z-09 is split into four parts (ZERO_OPEN_BACKLOG): 09a the export job and the audit export, 09b the other exports on it, 09c the security alerts, 09d the "Signed in now" tab.

1. **Limits (D-08):** `export_max_rows` 100,000, `export_daily_starts` 10 and `export_file_seconds` 86,400 are approved security parameters, installed by `db/security/install-approved-parameters.sql` with the decision's date. DECIDED.
2. **Permission:** starting needs `audit.export` for all branches; `audit.view` alone is refused (403 in the API, ACB04 in the database). The job kind `export_run`/`audit_export` in `app.job_kinds` names `audit.export`, so the job binds only while the starter still holds it. DECIDED.
3. **One at a time (D-08):** a unique index over a company's queued and running exports, and `app.start_export` checks under the company row lock: `409 export_running`. DECIDED.
4. **Starts a day (D-08):** counted per person from midnight of the company's day, failed exports included, because a start is what is limited: `409 export_limit`. DEFAULT reading: "a day" is the company's calendar day.
5. **The job:** the API records the export and queues a River job carrying a job token (`issue_job_token`) in the same transaction. The worker binds with `app.bind_job` as the first statement, so the token must be the one its own running job carries (KL-40). It then begins, reads at most limit + 1 rows, writes the CSV to storage (`storage.Storage.Put`, new) and records the file in one transaction. If the commit fails, the object is deleted. Over the limit, the export fails with `too_many_rows` and makes no file. On the last attempt, a failure is recorded as `failed`. A job that never ran (for example with no storage configured) is closed as `failed` by the maintenance purge after two job-token lifetimes. DEFAULT: the 10-minute job timeout and the two-lifetime close.
6. **The file (D-08):** purpose `export`, a server file nobody can upload (`files.ServerFiles`, not an upload purpose). `bound_user_reads_file` allows only the starter, until it expires. The 5-minute link comes from `getDownloadLink` and is audited (`file.download_link_issued`). After 24 hours the purge marks the file deleted, queues its object for the storage sweeper and stops offering it. DECIDED.
7. **Audit (D-08):** the start is `audit.export_started` (entity `export`, details `{kind}`), and each download is `file.download_link_issued`. DECIDED.
8. **CSV:** a UTF-8 byte order mark, CRLF line ends and UTC times. The columns are time, actor type, actor ID, actor, action, entity type, entity ID, request ID and details (JSON). Formula-like text is prefixed with an apostrophe (`reports.CSVField`). DEFAULT columns.
9. **Web:** the audit log's "Export CSV" button (audit.export only) exports the applied filters, or the last 30 days of the company's calendar when none are applied (the design's "Last 30 days · CSV"). It polls the operation and offers "Download CSV". Each refusal and failure is put in words.
10. **getOperation:** only the starter's exports are shown; another person's answers 404. The result adds `rowCount` and `expiresAt`. `fileId` stays (a nullable field would break the contract); once the file is deleted its link answers 404 and the web says so.
11. **Demo and browser tests:** the served API runs the export worker (`apitest.StartWorker`, handler-only: no maintenance or periodic job), so an export finishes there as in production. Production runs it in `api worker` whenever storage is configured. Without storage, exports wait and are closed as failed (#5).

## IMP-231 — Z-09b1: the saved-report export under the export rules (owner decision D-08, 2026-12-20); DECIDED, with DEFAULTS as marked

1. **Permission:** `reports.export` (00113), separate from `reports.view` as D-08 requires. HR holds it by default, as it holds `reports.view`; an org admin may assign it. Not sensitive: the reports are aggregates. An export still needs everything a run needs: `reports.view`, the report's module codes, and only the people the viewer's grants cover. DEFAULT (code name and holders).
2. **Made in its request, kept like every export (INTERPRETATION of "a background job", recorded for owner acceptance):**
   - A saved report runs under the viewer's own grants, through tenant policies the worker role cannot read. A background job would need a second, definer-run copy of every report's query, and that copy could drift from what the viewer sees.
   - So the export is made in its start request, in the viewer's own bound transaction, and kept exactly as the job keeps its files. `app.record_export` records it as already succeeded:
     - a private file of the starter's, through the 5-minute link, deleted after `export_file_seconds`;
     - counted in `export_daily_starts`;
     - refused while another export of the company runs, and over `export_max_rows`.
   - A report is at most 366 days of aggregates (RPT-004), so the request stays short. The audit-log export, which can be large, stays a background job (IMP-230).
3. **Contract:**
   - `exportSavedReport` answers 200 with `{exportId, fileId, fileName, rows, expiresAt}` instead of inline base64 content. This changes the response, approved under D-08; there are no external clients.
   - 409 `export_running` or `export_limit`; 422 `validation_failed` with field error `too_many_rows`; 503 without storage.
   - Rate limit `export`.
4. **Web:**
   - Export CSV appears only with `reports.export`. It opens the file at once through the download link and says "Exported N rows. Only you can download it; it is deleted after 24 hours.", with "Download again".
   - Refusals are explained in words, shared with the audit log (`features/files/export-messages.ts`).
5. **Audit:** `report.saved_exported` gains the export's ID. The download is audited by `file.download_link_issued`, as for every export.
6. **CSV helpers:** move to `internal/platform/csvfile`, shared by the reports and the export job. `reports.CSVField` and `reports.CSV` remain as wrappers.
7. **Seed:** the journeys' administrator, the demo's Asha and the report journey's reader hold `reports.export`.

## IMP-232 — Z-09b2: the payroll files under the export rules (owner decision D-08, 2026-12-20); DECIDED, with DEFAULTS as marked

1. **Permissions (migration 00114):**
   - `payroll.bank_advice.export` for the bank advice and `payroll.filings.export` for the statutory files (ECR, ESI upload and register, PT register, Form 130 Part B/C draft). D-08 requires each export to have its own permission, separate from viewing or managing.
   - Both are sensitive and admin-assignable. The payroll role holds both by default, as it holds run management, and an org admin may assign them. DEFAULT (code names and holders).
   - A file still needs everything it needed before: all-branch `payroll.runs.manage`, and bank-detail access for the bank advice (Q-28). `app.record_export` checks the export code itself for the whole company, so a branch grant is not enough. A payroll file is company-wide.
2. **Made in its request, kept like every export (same INTERPRETATION as IMP-231):**
   - Each file is built in the request under the caller's access. The bank advice opens account numbers with the caller's bank-detail access. It is then kept through `app.record_export` as a private export file of the caller's:
     - downloaded through the 5-minute link;
     - deleted after 24 hours;
     - counted in `export_daily_starts`;
     - refused while another export of the company runs, and over `export_max_rows`.
   - A refused bank advice export rolls back the batch it would have recorded, so a retry makes the same batch.
3. **Content type:** `app.record_export` now names the file's content type: `text/csv`, `text/plain` (the ECR) or `application/pdf` (Form 130). It must agree with the name's extension. The name allows capitals and underscores, as the statutory names use them. `exports.SafeName` turns any other character into a hyphen.
4. **Contract (changed response, approved under D-08; there are no external clients):**
   - **BankAdvice** loses `payments`, so the answer no longer carries full account numbers. It gains `fileName`, `exportId`, `fileId` and `expiresAt`. The CSV is made by the API (`adviceCSV`, in the same layout the web made before) and is in the file only.
   - **StatutoryFile** loses `content` and gains `exportId`, `fileId` and `expiresAt`.
   - Errors: 409 `export_running` or `export_limit`; 422 `too_many_rows`; 503 without storage.
   - Rate limit `export`.
5. **A file with no line is not kept:**
   - An ECR when no one paid has a UAN recorded would be empty, and a file must have content. The answer then carries the warnings that name who is left out, with `rows` 0 and no `exportId`, `fileId` or `expiresAt`. No export is counted.
   - The screen says "No ECR was saved: nobody paid in this run can be in it."
   - This was found by the statutory filings browser journey: its companies record no UAN.
6. **File names:**
   - A settlement run's bank advice is named after its employee (`settlement-bank-advice-<code>[-batch-N].csv`). Any other run's is named after its period and the off-cycle run's name. These are the names the web used before; the API now sets them.
7. **Audit:** `payroll_run.bank_advice_exported` and the statutory files' audit actions now include the export's ID. They still record no number or pay.
8. **Web:**
   - The buttons appear only with the export code for all branches. The statutory filings screen otherwise lists the runs without their files and says the permission is needed.
   - A file opens at once through the download link. "Only you can download it; it is deleted after 24 hours." The statutory screen also offers "Download again".
   - Refusals are explained in words (`features/files/export-messages.ts`). A bank advice over the row limit cannot be split, so its message asks the platform operator to raise the limit.
   - `bankAdviceCsv`, `contentBytes` and `statutory-files.ts` are removed, because the API makes the files. Their unit test moved to Go (`TestAdviceCSV`).
9. **Seed:** Pooja Payroll (the journeys) and the demo's Asha hold both codes.
10. **For the owner (OPEN QUESTION recorded, not a blocker):** the Form 130 draft is one export per employee. Drafting a whole company at year end would therefore exceed `export_daily_starts` (10 a person a day, D-08) and the export rate limit (10 a session an hour). The limit is a platform parameter and can be raised for that period. A bulk draft, one export for many employees, is not built.

## IMP-233 — Z-09b3a: the live report tabs' CSV exports under the export rules (owner decision D-08, 2026-12-20); DECIDED, with DEFAULTS as marked

1. **The browser no longer makes a report's CSV.**
   - Export CSV on the headcount, joiners and leavers, leave, attendance and timesheet hours tabs calls `exportReport` (`POST /reports/exports`). It sends the report, the period (headcount: its day as `to`) and the branch and department filters on screen.
   - The API runs the same report under the viewer's access. It lays the table out as the saved-report export does (`reports.Table`, `exportName`), so the columns and file names are unchanged. It keeps the file through `app.record_export` as a private export file of the viewer's (IMP-231 item 2).
2. **Kind and permission (migration 00115):** a new export kind, `report`, needs `reports.export`, as the saved reports' kind does. It counts in `export_daily_starts` with every other export.
3. **Checks:**
   - `reports.export`, then everything the report's GET needs (`reports.view`, the directory and the module's codes).
   - A period report needs `from` (422 `required` at `/from`) and at most 366 days (422 `too_long`).
   - 409 `export_running` or `export_limit`; 422 `too_many_rows`; 503 without storage.
   - Rate limit `export`.
4. **Audit:** `report.exported` (a new application audit action), with entity `export` and the export's ID, report, period and row count. It records no figures.
5. **Web:**
   - The tabs show Export CSV only with `reports.export`. The shared `ExportFileButton` (`features/files/export-button.tsx`) opens the file through its link and says "Exported N rows. Only you can download it; it is deleted after 24 hours.", with "Download again".
   - The saved reports use the same button, so the code that was in saved-reports moved there.

## IMP-234 — Z-09b3b: the payroll register, journal and payroll reports' CSV exports under the export rules (owner decision D-08, 2026-12-20); DECIDED, with DEFAULTS as marked

1. **The browser no longer makes a payroll CSV.**
   - The run page's Register and Journal buttons, and Export CSV on each payroll reports tab, call `exportPayrollReport` (`POST /payroll/reports/exports`). The tabs are cost by department, salary structure, year to date, tax declarations, gratuity and the register by month.
   - The request names the table and the parameters its GET takes:
     - `runId` for the register and the journal;
     - `period` for cost by department;
     - `employeeId` and `taxYear` for year to date;
     - `taxYear` for the tax declarations, the current year by default;
     - `asOf` for gratuity, today by default.
   - A missing parameter is 422 `required` at its pointer.
2. **The same reads as the views.** Each GET's reading is now a function, such as `registerOf` and `departmentCostOf`, that the view and the export share. It holds the view's own permission check, so the export reads exactly what the view would.
   - The view audits its read as before.
   - The export audits `payroll.report_exported` (a new application audit action) on the export, with the table, its parameters and the line count, never a figure.
3. **The files are the same.**
   - The register, the journal and the report CSVs moved to Go (`internal/payroll/payroll_csv.go`) with their column order, names and file names unchanged.
   - The checks moved with them:
     - a register line's earnings must make its gross;
     - its deductions and net must make its gross;
     - the lines must add up to the run's totals;
     - the journal must balance.
   - The web tests of these files moved to `payroll_csv_test.go`.
   - Two choices of this unit (DEFAULT):
     - A declaration's submitted day is now India's day. The browser took the day of the UTC timestamp, which was the previous day for a submission before 05:30 IST.
     - A file's row count is its lines after the header, the total line included.
4. **Permission (migration 00116), DEFAULT:**
   - `payroll.reports.export` is sensitive and admin-assignable.
   - The payroll role holds it by default, and an org admin may assign it, for example to the finance viewer.
   - Reading payroll (`payroll.runs.view`, `payroll.salary.view`) never implies it.
   - The new export kind `payroll_report` counts in `export_daily_starts` with every other export, waits while another export runs, and keeps its file for `export_file_seconds`.
5. **Web:**
   - The buttons show only with `payroll.reports.export`. The register and journal buttons say "<Register|Journal> saved as <name>: N rows. Only you can download it; it is deleted after 24 hours." The report tabs use the shared `ExportFileButton`.
   - A table over the row limit says "This table has more than 100,000 lines, over the export row limit. Ask the platform operator to raise the limit, then export again.": a run's or a day's table has no shorter period to choose.
6. **No browser-made data export remains.** The browser's `toCsv`, `csvField` and `download` are removed; the server's `csvfile` package, which makes every file, now has its own tests. What the browser still saves:
   - the holiday calendar (`.ics`), which holds no personal data and is visible to everyone;
   - single payslips and settlement statements, which the API makes and audits per person.

## IMP-235 — Z-09d: the audit log's way to who is signed in now (KL-90); DECIDED

- KL-90 named a "Signed in now" tab on the audit log. The owner's design export of 2026-12-12 (`Audit.dc.html`) has no such tab. Its audit page has an **Active sessions** header action that links to the Roles page's sessions section (`Roles.dc.html#sessions`). That section is built as the "Signed in now" tab of Users & roles (IMP-216, `/admin/users?tab=sessions`).
- Built as the design has it: /audit's header shows **Active sessions** (a link styled as a button, with the users icon) to `/admin/users?tab=sessions`, for people who hold `users.view`, the tab's own permission. Without it, the link is not shown.
- Test: `activity-pages.spec.ts` "the audit log links to who is signed in now" (red first: the link was missing). KL-90 is resolved.

## IMP-236 — Z-09c: the security alerts (owner decision D-08, 2026-12-20; KL-27); DECIDED, with DEFAULTS as marked

D-08 sets the alerts, their levels and recipients, and says the thresholds are platform settings. It also says alerts carry no secrets or personal data: the event, the company and where to look. Migration 00117 builds them.

- **Levels (D-08).** The levels are kept in `app.security_parameters`, installed by the owner-run `db/security/install-approved-parameters.sql` with the D-08 approval: `alert_lockouts` 10, `alert_lockout_minutes` 15, `alert_denials` 20, `alert_denial_minutes` 10, `alert_unknown_sign_ins` 50, `alert_unknown_minutes` 10, `alert_daily_exports` 3. Changing a level is the platform operator's install step, as for every other platform parameter (DEFAULT: no console editor; the parameters have none today). A missing level turns its alert off; nothing refuses.
- **Company alerts.** They go to the company's active admins (`app.is_admin_equivalent`, the recipients of the existing security notices), in the app and by email. Each is a mandatory notification type in the Security group, linking to /audit:
  - `security.lockouts_alert`: lock starts in the company, whether password, re-authentication or two-step, reaching 10 within 15 minutes;
  - `security.denials_alert`: refused requests by one signed-in person, or from one address, reaching 20 within 10 minutes;
  - `security.exports_alert`: a person's 4th export of the company day ("more than 3").
  
  Each alert fires once, as the count reaches its level. The titles name no person, figure or address (test 84's rule).
- **Platform alerts (DEFAULT surface).** There is no platform notification channel or email outbox: `auth_email_outbox` requires a company. Platform alerts are therefore rows in the platform audit log, action `platform.security_alert`, with no platform user and details `{kind, count?, minutes?, urgent?}`. The kinds are:
  - `platform_lockout`: every lock start of a platform admin's password or two-step;
  - `unknown_sign_ins`: sign-ins for accounts that do not exist (a company's or the platform's) from one address, reaching 50 within 10 minutes;
  - `tenant_binding_refused`: urgent, naming the company.
  
  The console's overview counts them for the last 24 hours, urgent ones apart (`alerts24h`, `urgentAlerts24h`), and lists them under "needs attention". The audit log reads each alert in words, with "System" as its actor. An email to the operators waits for a platform mail channel, which is recorded as a gap in the handoff.
- **How events are caught.**
  - Lock starts are caught by triggers on `password_credentials`, `mfa_totp_factors` and `platform_users`, when `locked_until` moves from past or empty to future. This covers sign-in, re-authentication and two-step, and an extended lock is not a new one.
  - Exports are caught by a trigger on `export_jobs`, which covers both export routes.
  - The API reports what only it sees, through three acube_auth functions: `auth_record_denial`, `auth_record_unknown_sign_in` and `auth_record_binding_refusal`. The platform has its own `platform_record_unknown_sign_in`, one runtime role per function (test 10).
- **What counts (DEFAULT, from SECURITY_CONTROLS §9).**
  - A denial is a 403 answered to a signed-in session's request, the CSRF refusal included. A 404 is not counted: it cannot be told apart from a real missing record.
  - A tenant-binding refusal is either of two things. The first is a write that a row-level security policy refused (`db.IsRowSecurity`; the API checks permissions first, so this never happens in normal use). The second is an idempotent request whose binding changed between reservation and storage.
  - An ended or expired session is the ordinary 401, not a binding refusal: alerting on it would page on every expiry.
- **Privacy.** Signals (`app.security_signals`, internal, kept one day) hold addresses as sha256 hex only. The alerts hold kinds and counts only.
- Tests:
  - DB: test 139 (every alert, its level, once, no personal data, roles, the posture counts, a missing level); tests 10, 38 and 84 updated.
  - Go: TestAnUnknownAccountSignInIsCountedForTheAlert, TestRepeatedDenialsAlertTheCompanysAdmins, TestTranslateMarksARowSecurityRefusal.
  - Web: platform-logic.test (attention items, alert labels, "System").

## IMP-237 — Z-10: mail to disabled users and suspended companies (owner decision D-09, 2026-12-20; KL-44); DECIDED, with DEFAULTS as marked

- **At send time.** Migration 00118 adds a skip step to `app.mailer_claim_next`, before a row is claimed, like the existing sending-off step. A row is skipped when its company is suspended or its recipient user's sign-in is disabled. The row then fails with `company_suspended` (the company is checked first) or `user_disabled`. A notification's queued email delivery becomes `suppressed` with the same reason. `app.notification_delivery_summary` names both reasons, and the Email delivery card counts them on the "not sent" line, which names every reason that has a count.
- **Sent anyway (D-09).** `app.mail_always_sent` (internal) lists the account owner's security notices:
  - the kinds `password_reset`, `email_change_confirmation` and `email_changed_notice`;
  - notifications of the types `security.email_changed`, `security.authenticator_reset`, `security.two_step_enabled`, `security.google_linked`, `security.google_unlinked` and `security.account_contained`.

  The company's security alerts (Z-09c) are not the owner's notices: a suspended company's alerts are skipped (DEFAULT, test 140).
- **Not applicable today.** D-09 keeps a suspended company's suspension, reactivation and billing notices to its admins. None is sent by email: the suspension request notice is in the app only, and there is no billing. There is therefore nothing more to exempt; a future one must be added to `mail_always_sent`. Exited employees' documents are delivered on request, outside the outbox.
- **Tests:**
  - db test 140, red first: before 00118 every row was claimed;
  - TestMailSkipsDisabledUsersAndSuspendedCompanies, over SMTP;
  - integrations-page.test, red first: the card's reasons.

## IMP-238 — Z-11: the manager's team view (owner decision D-01, 2026-12-20; KL-80, RBAC-006); DECIDED, with DEFAULTS as marked

- **Who.** A reporting manager sees their **current direct reports**, with no grant: the reporting line in effect on the company's date (`employee_positions`, `effective_to` exclusive), as `app.bound_user_manages_employee` reads it. Indirect reports are not included. A former manager loses access on the day the line changes; a future manager has none yet. A leaver (`exited`) is left out; a joiner before their first day is shown as onboarding (DEFAULT: they will report to the manager).
- **Database (migration 00119).**
  - `app.my_team()` and `app.my_team_member(uuid)` return the limited view: name, employee ID, designation, department, branch, work email and phone, joining date and status.
  - `app.bound_user_manages_team()` feeds the session's `managesTeam`.
  - The `leave_adjustments` and `leave_year_closing_lines` read policies now include the bound user's direct reports (`app.bound_user_reports()`), as `leave_requests` already did, so a manager's balance read counts the report's adjustments and carried-forward days.
- **API.** `listMyTeam` (`/team/members`) and `getMyTeamMember` (`/team/members/{employeeId}`; 404 for anyone else). `listEmployeeLeaveBalances` lets the reporting manager read a direct report's balances; `listEmployeeAttendanceDays` already did. The full record (`getEmployee`) stays behind `employees.records.view`.
- **Not shown (D-01).** Pay, bank, tax and statutory numbers, Aadhaar, personal contact details, documents, family and nominees. The view's columns are fixed in the database function (test 141 pins its signature).
- **DEFAULTS.**
  - **Photo:** the system keeps no photos, so initials stand in for one, as on the Employees list.
  - **Work phone:** the record's `mobile_phone`, the only phone it holds.
  - **Reporting line:** shown by the page itself, since every person listed reports to the viewer.
  - **Logging:** reads are not audited, as other record reads are not (`getEmployee` has `x-acube-audit: none`), which is what D-01 asks.
- **Web.** "My team" heads the Team menu for a person with a current direct report (`when: "manager"`, from `session.managesTeam`). Its list follows the design's Employees list scoped to the manager (Employees.dc.html, `roleId === "manager"`). A report's page shows their card, their leave balances for the year and their attendance month (the existing month calendar and day panel, without the shift panel, which needs attendance permissions).
- **Tests:**
  - db test 141 (red first: `app.my_team()` did not exist): the signature, direct only, the line on the company's date, the joiner and the leaver, another company, no session, and the leave adjustment policy;
  - TestTheManagersTeamView (red first on the policy: the manager saw an adjustment as 0): list, card, 404s, 403 on the full record, balances, attendance and `managesTeam`;
  - navigation.test and my-team.test (red first), and e2e `team-members.spec.ts` at every size and theme.

## IMP-239 — Z-12: custom roles (owner decision D-02b, 2026-12-20; KL-78) and project scope (KL-88); DECIDED, with DEFAULTS as marked

- **Who.** An organization administrator creates, changes and retires roles. "Organization administrator" is checked by permissions, never by role name: use of `access.roles.assign`, the existing admin-equivalence rule (`app.is_admin_equivalent`: all-branch user and role management, and may assign every code), and a two-step-verified session (`app.require_role_administrator`; ACB04, 403, otherwise).
- **Sensitive permissions (D-02b).** D-02b's list (managing users and roles, setting salary, payroll runs, bank details, data erasure, company settings) is now all sensitive: migration 00120 marks `access.roles.assign`, `users.manage` and `organization.settings.manage`, the three that were not (27 sensitive codes). Sensitive codes gate grants and role changes, as before (Triggers B and C).
- **Creating (`app.admin_create_role`, `POST /roles`).** A name (1 to 100 characters, unique among the company's active roles in any case), what it is for (up to 500), the role it starts from, and two-step.
  - The role is created empty and custom: never `is_system`, with the key `custom_` and 32 letters, which no default role or module backfill can match.
  - The base role's permissions are then proposed through `app.admin_request_role_change`: a set with a sensitive permission waits for a second administrator (`pendingRequestId`), anything else applies at once. A second approval therefore reuses the role-change rules, approver checks and audit.
  - Audited as `role.created` (name, base role, two-step).
- **Changing (`app.admin_update_role`, `PUT /roles/{roleId}`).** A custom role's name and description, and any role's two-step setting. A default role keeps its name (`409 system_role`). Audited as `role.updated`.
- **Two-step.**
  - A custom role requires two-step when it is set to, or while it holds a sensitive permission for use (`app.role_requires_two_step`, read by `app.user_is_privileged`).
  - **DEFAULT:** the default roles keep their approved settings (D-02). Finance viewer, which views salaries and payroll runs, keeps two-step off unless an administrator turns it on, which is now possible for any role.
  - Once on, two-step can't be turned off while the role holds a sensitive permission (`409 two_step_required`).
  - The API returns `requiresTwoStep` (in effect) and `twoStepSetting` (the role's own).
- **Retiring (`app.admin_retire_role`, `POST /roles/{roleId}/retire`).**
  - Only a custom role that no one holds and that has no open role-change or grant request (`409 role_held`, `pending_requests`, `system_role`, `already_retired`).
  - A retired role is kept for history. Triggers refuse granting it, changing its permissions and new requests for it, and retirement is final. Audited as `role.retired`.
  - Its name is free for a new role.
- **DEFAULT, no version on details.** Changing a role's details carries no version; the last save wins. Permission changes keep their version binding (412).
- **Project scope (KL-88).** D-02b settles grant scope: roles are granted per branch or for all branches, with no third scope. Team access comes from the reporting line (D-01, IMP-238), and a branch-limited grant of a project permission covers the projects the person manages (IMP-064). The grant dialog now says so when a role with a project permission is granted for selected branches.
- **Web.**
  - "New custom role" opens the design's drawer fields (Roles.dc.html): role name, start from, what it is for. A "Require two-step sign-in" box is added (D-02b; the design's drawer has none).
  - A role shows Custom or Default, Retired, Sensitive role and Two-step required. "Edit details" and "Retire" (custom roles with no holders) are shown to holders of `access.roles.assign`; the API refuses anyone else.
  - Retired roles are listed last and are never offered in the grant dialog.
- **Tests:**
  - db test 142 (red first: the sensitive flags), with tests 10's pins (27 sensitive codes; three new functions; three invoker helpers);
  - TestCustomRoles (written after the handlers);
  - users-roles.test (red first: six custom-role tests and the KL-88 hint);
  - e2e `access-pages.spec.ts` "custom roles in the roles tab", and real-API `custom-roles.spec.ts`.

## IMP-240 — Z-13: a privileged invitee goes straight into two-step set-up (KL-68), and enrolment shows a QR code (KL-62); DECIDED, with DEFAULTS as marked

- **What the design asks (16-03-c1 states 2 and 3; navigation flow "Accept invitation").** Accept, then for a privileged role "Set up two-step verification: Your role needs it before you can use administrator, HR or payroll features": a QR code, or the key to type, the 6-digit code, "Verify and continue", the recovery codes, then home.
- **The rule is unchanged.** A user whose roles require two-step (`app.user_is_privileged`) holds no permission until the session is two-step verified (11.5). Confirming enrolment verifies the current session, so the permissions apply at once.
- **The session says so.** Migration 00121 adds `app.bound_user_requires_two_step()` (acube_app only), and the session body gains `twoStepRequired` (test 143; Go TestTheSessionSaysWhenTwoStepIsRequired, TestAPrivilegedInviteeIsToldToSetUpTwoStep).
- **The set-up page.** Accepting an invitation now goes to `/setup/two-step`, in the signed-out frame like the invitation. Anyone whose roles don't require two-step, or who has it on, is sent home. The page starts the set-up at once. If the server asks for the password first (D-04), the password step shows. After the recovery codes, the person goes home.
- **DEFAULT, a prompt rather than a forced redirect.** On every page, a privileged person without two-step sees "Set up two-step verification" with "Set it up now". Self-service pages, which need no permission, stay usable. Signing in does not redirect; the prompt is on the first page.
- **QR code (KL-62).**
  - No QR library is installed, and adding one needs the owner's approval, so the project carries its own encoder (`apps/web/lib/qr.ts`): byte mode, error correction level M, versions 1 to 10 (up to 213 bytes), with the mask of lowest penalty, following ISO/IEC 18004.
  - It runs in the browser on the `otpauth://` link the page already holds, so the key goes nowhere new.
  - It is drawn black on white with a 4-module quiet zone in both themes, so phones can scan it. It is named "QR code to scan with your authenticator app"; the key and the "Open in an authenticator app" link stay.
  - It is shown at the profile enrolment, at the set-up page and at the platform's first enrolment.
  - **Verification:**
    - unit tests check it against values from the standard: the 1-M Reed–Solomon example, the format string and BCH property, the version 7 information and the byte capacities;
    - an independent decoder written in the test reads back every symbol (format copies, alignment patterns, zigzag order, block syndromes, the byte stream);
    - the real-API journey completes enrolment from the shown key.
  - No QR decoder is installed here, so no camera scan was done. **Owner acceptance testing should scan it with a phone authenticator once.**

## IMP-241 — Z-20: every statutory value is configurable in the UI, versioned with its date, source and reliability, and a payroll adviser confirms and locks it (D-10; BR-PAY-001; KL-153); DECIDED, with DEFAULTS as marked

- **The owner's decision (D-10, 2026-12-20).** The researched values are owner-approved, not adviser-verified. Every value is configurable in the UI, versioned with its date, source and tag; old runs keep their version; a payroll adviser confirms and locks during UAT through a sensitive permission. Until then: "Owner-approved; awaiting adviser confirmation", and nothing claims compliance.
- **Families.** The statutory package's rule sets are stored as families with dated versions: `pf`, `esi`, `pt:<state>`, `lwf:<state>`, `gratuity`, `bonus`, `tax`, `no_pan`. Migration 00122 seeds `app.statutory_rule_defaults` (17 rows; corrected 2026-12-20 in Z-21b, first written as 19) from the Go defaults; `TestDefaultsSeed` fails if the seed and `statutory.Defaults()` drift (regenerate with `-update`).
- **Company versions.** `statutory_rule_versions` (no grants; definer functions only) hold a company's versions with their reason and author. A company version of the same family and date replaces the default for that company. `app.company_statutory_rules()` returns the company's view with each version's fingerprint (`app.statutory_rule_sha`, sha256 of the canonical JSON) and its confirmation.
- **Every computation reads the company's rules.** `companyRules(ctx, tx)` replaces every `statutory.Defaults()` call outside the statutory package: runs, declarations and their report, gratuity (HR and self-service), statutory outputs and Form 130, tax proofs, the PF ceiling. The PF ceiling setting under Statutory outputs still overlays the PF family (IMP-187).
- **DEFAULT, old runs keep their rules without a snapshot.** A new version must start after the last closed payroll month (`app.policy_closed_through`), 409 `closed_period` otherwise, so the company's rules reproduce every closed run. Adding the same rule from the same date is 409 `no_change`.
- **Checked twice.** The web form checks each field (rupees, percents, bands, months); the API decodes each family strictly (`statutory.CheckVersion`: unknown fields refused, rupees and percents in range, bands ascending); the database checks the family name, the tag, the reason, and an alternative for a C tag.
- **The adviser.** `payroll.statutory.confirm` (tenant, sensitive, admin-assignable; no default role holds it; only `org_admin` may assign it, for example through a custom "Payroll adviser" role, D-02b). Confirming names the fingerprint read (409 `changed` if it moved meanwhile, 409 `already_confirmed`). **DEFAULT:** a family with any confirmed version is locked: the payroll settings holder may no longer add a version (403 `statutory_rule_locked`); the adviser may, and their version is recorded as confirmed by them. Audited: `statutory_rule.versioned`, `statutory_rule.confirmed`.
- **File formats (KL-153).** The statutory files' formats stay in code; `statutory_format_confirmations` records the adviser's confirmation per format key (`POST /payroll/statutory-formats/{format}/confirmations`, audited `statutory_format.confirmed`). A format is `provisional` until confirmed, and its confirmation shows in the rules screen, the output settings and each exported file's result. **DEFAULT:** the files keep their "Verify before filing" mark after confirmation; a changed layout gets a new key.
- **Screens.** Payroll › Settings › Statutory rules (`/payroll/settings/statutory-rules`, the design's "Statutory component" tabs): EPF, ESI, Professional tax and Labour welfare fund (with a State choice), Gratuity, Bonus, Income tax, Tax without a PAN and File formats; each card shows the version in force with its source, reliability and origin, the version history, "Add a version" (from the day after the last closed month; source, reliability, the other reading for a C tag, and why it changes) and, for the adviser, "Confirm and lock". Payroll settings links to it; an adviser who holds nothing else sees only that link. The labels "Provisional: CA to confirm" in policy settings, the run's PF explanation and the PF ceiling setting now read "Owner-approved; awaiting adviser confirmation".
- **Tests.** db 144 (and 10, 14, 16, 58); Go statutory rulesjson_test (seed, round trip, canonical JSON equal to PostgreSQL's, checks), TestStatutoryRulesAreVersionedAndConfirmed (a Karnataka PT version from December changes December only), TestStatutoryRulesStayInTheirCompany, TestStatutoryFormatsAreConfirmedByTheAdviser; web statutory-rules-spec.test, statutory-rules.test, statutory-outputs.test, policy-settings-page.test, payroll.test; e2e statutory-rules.spec (mocked, every size and theme; real API with a seeded adviser in both companies).

## IMP-242 — Z-21a: the Income-tax Act 2025's old-regime deductions count in TDS within the adviser's limits, and the HRA exemption counts what was paid (D-10; BR-TAX-001, BR-TAX-002; KL-104 resolved, KL-112 part); DECIDED, with DEFAULTS as marked

- **Research.** `.project/research/Z21_STATUTORY_RESEARCH_2026-12-20.md` section A read the 2025 Act on incometaxindia.gov.in: s.126 (80D) ₹25,000 self and family and ₹25,000 parents, ₹50,000 each for a senior; s.127 (80DD) ₹75,000, ₹1,25,000 if severe; s.128 (80DDB) ₹40,000, ₹1,00,000 for a senior patient; s.129 (80E) interest in full; s.133 (80G) at 100% or 50% within 10% of adjusted gross total income; s.124(3) (80CCD(1B)) ₹50,000; s.153 (80TTA/80TTB) ₹10,000 on savings interest, ₹50,000 on all deposit interest at 60 and over. All old regime only. The owner approved the researched values (D-10); they are owner-approved, awaiting the adviser, and configurable on Payroll › Settings › Statutory rules › Income tax.
- **The tax rule.** `statutory.TaxRule` gains `cap80dd`, `cap80ddSevere`, `cap80ddb`, `cap80ddbSenior`, `cap80gPercent`, `capNps`, `capSavingsInterest`, `capSeniorInterest`, each optional: absent means the deduction is not given (the side that deducts more tax). The 2026-04-01 default carries the values above; migration 00123 re-seeds `app.statutory_rule_defaults` (the generated seed block moved to 00123; `TestDefaultsSeed` reads it). **DEFAULT:** a product update of a default changes runs from then on; approved runs keep their stored lines.
- **The engine.** `AnnualTax` under the old regime subtracts each deduction within its limit: 80D self by the employee's age at the year's end, parents by the declared flag; 80DD and 80DDB by their flags (**DEFAULT:** the deduction is the lower of the amount declared and the limit, the lower reading of the "up to" wording); 80E in full; savings interest under 60, all deposit interest from 60; NPS; then 80G limited to `cap80gPercent` of the income left (**DEFAULT:** one 10% limit across all donations, the declared amount being the deductible amount after the 50% or 100% rule).
- **The declaration.** Migration 00123 adds `d80d_self`, `d80d_parents`, `d80d_parents_senior`, `d80dd_severe`, `d80ddb_senior`, `d80ccd_nps` to `tax_declarations` and its submission copy; the copy trigger now names its columns. The API's `otherDeductions` gains them, optional on a write (absent is nil or false) and always returned. The estimate, runs, off-cycle runs and Form 130 Part C (each deduction shown before its limit) apply them; the declarations report and its CSV show health insurance and NPS.
- **Proofs.** Sections `d80d_self`, `d80d_parents` and `nps` are added; once proofs are due, every section counts at most its verified amount (80DD, 80DDB, 80E and 80G now count too). The proof detail's limit follows the declaration's flags and the employee's age.
- **HRA exemption (KL-104).** The exemption now uses the HRA and Basic earlier regular runs actually paid (line items), this month's computed items and the salary only for the months to come, so a month with loss of pay or a different split counts what it paid. Basic stays the wages-class earnings other than HRA (**DEFAULT**, as IMP-105). An off-cycle run counts its month at the salary.
- **The 50% cities (fixed).** The rent step named four metro cities and put Bengaluru under 40%, against the researched rule (PAYROLL_STATUTORY_SOURCES.md section 1: the Income-tax Rules 2026, reported as rule 279, give 50% in Mumbai, Delhi, Kolkata, Chennai, Bengaluru, Hyderabad, Pune and Ahmedabad). The choice and the contract now list the eight.
- **Screens.** The declaration's Other deductions step lists health insurance (self and parents, with "A parent covered is a senior citizen"), 80DD (with "The disability is severe (80% or more)"), 80DDB (with "The patient is a senior citizen"), 80E, 80G and NPS, each "Counted in the estimate and TDS, within the limit your payroll team configures"; payroll's sheet shows the flags; the proofs screen drops "not yet used for TDS"; the rules screen edits the eight new limits ("None set: no deduction" when empty).
- **Tests.** db 145; Go statutory TestOldRegimeDeductionsOfThe2025Act, TestDeductionLimitsInTheStoredForm, TestDefaultsSeed; payrun TestDeclaredDeductionsLowerTheYearsTax, TestHRAExemptionFollowsWhatWasPaid; filings TestForm130OtherDeductions; payroll TestTaxEstimate, TestTaxDeclarations, TestHRAExemptionCountsWhatEarlierRunsPaid, TestTaxProofs, payroll_csv_test; web declaration.test, declarations.test, my-tax-proofs.test, tax-proofs-logic.test, payroll-reports.test, statutory-rules-spec.test; e2e payroll-pages (declaration), tax-proofs-pages, statutory-rules.

## IMP-243 — Z-21b: ESI coverage lasts to the contribution period's end, the disability ceiling applies, and no employee share at a low daily wage (D-10; KL-101 part); DECIDED, with DEFAULTS as marked

- **Research.** `.project/research/Z21_STATUTORY_RESEARCH_2026-12-20.md` section D: S.O. 2351(E) of 8 May 2026 (under the Code's s.2(26)) keeps an employee whose wages exceed the ceiling after the contribution period begins covered for the rest of it; the periods are 1 April–30 September and 1 October–31 March (Regulations 2026 reg. 5(1)); rule 19(1) charges ¾% and 3¼% of the wages payable, each rounded up to the next rupee (the engine already rounded up); S.O. 6338(E) keeps the low daily wage exemption (₹176, rule 52 in secondary sources).
- **Coverage.** A month is covered when its regular wages are within the ceiling, or the monthly earnings of the salary in force on the period's first day (or the joining day, if later) were, or an approved regular run earlier in the period charged ESI (`addESIPeriodStart`). Coverage is decided afresh at the next period's start. **DEFAULT:** a person recorded with the PT class "disability" (the RPwD benchmark disability) has the ₹25,000 ceiling; before, no one did.
- **Low daily wage.** The ESI rule gains `lowDailyWage` (optional; absent means no exemption; the default ₹176, tag C with the other reading). At an average daily wage (gross over the days paid) up to it, the employee's share is nil and the employer's is charged. Migration 00124 re-seeds the defaults (the generated seed block moved there).
- **DEFAULTS for the adviser.** Rule 19(2)'s three years without an employer share for a person with a disability: the employer share is charged and payroll claims the reimbursement. ESI on arrears is charged in the month paid (a secondary source reports an ESIC FAQ against contributions on earlier months' arrears; unverified).
- **Screens.** Payroll › Settings › Statutory rules › ESI: "No employee share up to a daily wage of" ("None set: no exemption" when empty).
- **Correction.** IMP-241 said the defaults seed has 19 rows; it has 17 (db 146 checks).
- **Tests.** db 146; Go statutory TestESILowDailyWage, TestDefaultsSeed; payrun TestESICoverageLastsToThePeriodsEnd, TestESILowDailyWageInTheRun; payroll TestESICoverageLastsToTheContributionPeriodsEnd (red without the loader); web statutory-rules-spec.test.

## IMP-244 — Z-21c: a PF member's options: EPF on higher wages (by the employee alone or jointly), the EPS-1995 higher pension, deferring the pension; joiners above the ceiling flagged for an EPS check (D-10; KL-163, KL-179 resolved); DECIDED, with DEFAULTS as marked

- **Research.** `.project/research/Z21_STATUTORY_RESEARCH_2026-12-20.md` sections B and C: EPF Scheme 2026 (G.S.R. 525(E)) paras 9(4), 18, 19, 28; EPS 2026 (G.S.R. 527(E)) paras 4, 7, 11, 12(9); EDLI 2026 (G.S.R. 526(E)) para 5(1); G.S.R. 847(E).
- **Per-employee options** (`employee_statutory_numbers`, migration 00125; recorded on the employee's Bank & IDs tab with the EPS membership by `employees.bank.manage` in scope; audited as `employee.pf_options_set` with the values, never a number): `pf_higher_wages` none / employee / joint; `eps_higher_pension` (joint and in EPS only; 422 joint_only, eps_only; database checks too); `eps_deferred` (in EPS only). Run inputs: a change marks a computed run's inputs changed; an approved run never changes.
- **Engine** (`statutory.HigherWagesPF`, applied after the capped PF in regular, off-cycle and settlement runs): each contribution is the month's on the full wages charged so far plus this run's, less the month's on those charged so far, never below nil. Employee alone: the employee's share and the admin charge on the full wages; the employer's on the ceiling. Joint: both shares on the full wages; EPS on the ceiling, the employer's rest to EPF. Higher pension: EPS 8.33% of the whole wage plus 1.16% of the part above ₹15,000, within the employer's share. EDLI stays on the ceiling throughout. The month's other runs' capped wages are now read from the EDLI wages (equal to the PF wages for anyone without an option), their full wages from the PF wages.
- **PF rule values** (configurable on Payroll › Settings › Statutory rules, versioned, optional): `higherPensionExtraPercent` (1.16) and `deferredPensionAge` (60), on both coded versions; the 2026 version's tag is now C (the other reading: 9.49% on the whole wage). Migration 00125 re-seeds the defaults.
- **Deferred pension:** EPS goes on past the company's EPS age limit to the deferred pension age for a member recorded as deferring.
- **EPS check flag** `eps_check`: a person joining in the month whose monthly PF wages are above the ceiling on the joining day and who is recorded in EPS; the run still charges EPS until payroll records otherwise (only payroll knows earlier EPF membership). With `eps_enrol` (G.S.R. 847(E)) the engine now raises both membership questions EPS 2026 para 7(1) leaves to the record.
- **DEFAULTS for the adviser:** the 9.49% split (8.33% on the whole wage and 1.16% above ₹15,000, not 9.49% on the whole); admin charges under para 19 on the employee's full wages; para 19's "voluntary" contribution modelled as 12% on the full wages (a different rate is not offered); the 1 Sep 2014 cutoff kept as history.
- **Screens.** Employee › Bank & IDs › Statutory IDs: "PF on higher wages" row; the dialog's "PF on wages above the ceiling" choice and the two options. Statutory rules › PF: the two optional values ("None set: not offered"). Run lines: "Check EPS membership".
- **Tests.** db 147; statutory TestPFOnHigherWages; payrun TestPFOptionsInTheRun, TestComputeFlagsAJoinerAboveTheCeiling; settlement TestSettlementJointHigherWages (red without the step), TestSettlementDeferredPension; payroll TestPFOptionsInTheRun (API, ECR, audit, approved run unchanged); web employees.test (the options dialog), statutory-rules-spec.test, payroll-logic.test.

## IMP-245 — Z-21d: any approved run closes its payroll month for settings; the Form 130 draft gains the period of employment, the employee's address and the form's Part C order (D-10; KL-156 part, KL-178 resolved; KL-164, KL-170, KL-177 resolved under D-10); DECIDED

- **Closed months** (migration 00126, `app.policy_closed_through_of`): a payroll month is closed for every payroll settings area (payroll, statutory outputs, the PF ceiling setting, the statutory rules) once any run of it is approved or paid, not only the regular run. An approved off-cycle or settlement run charged the month's PF headroom, ESI and tax under the rules then in force. The leave year keeps the regular run's months.
- **Form 130 draft** (research 2026-12-17, F4 and F5, secondary sources; the notified form was not readable): Part A-type block adds the period of employment in the tax year (joining and exit dates clipped to the year) and the employee's current address (address, city and PIN code as recorded on the profile; "Not recorded" otherwise). Part C follows the form's order with its subtotals: income under the head Salaries (salary less exemptions, standard deduction and, under the old regime, professional tax), other heads (declared other income; home-loan interest within its limit as house property), gross total income, the Chapter VIII deductions (declared, before their limits), total income, then tax. Totals are unchanged.
- **Under D-10** (the owner approved the researched rules and the run computation, recorded as owner-approved and not adviser-verified): the professional-tax projection in TDS (KL-164), PF across a month's runs (KL-170) and the split-month mechanics (KL-177) stand as built; the payroll adviser reviews them in UAT (an external step). A company version may replace a coded statutory version (Z-20), which answers KL-178's override question.
- **Moved to Z-28:** TDS deposited and the Form 138 receipt numbers on Part B (KL-156 F3), and the EPFO arrear or correction return (KL-162), both with the filing tracker.
- **Tests.** db 148; filings TestForm130PeriodAddressAndOrder; payroll TestForm130DraftOldRegime (address and period).

## IMP-246 — Z-21e: the Form No. 124 particulars on the declaration; the landlord's PAN threshold in the tax rule (D-10; KL-112 part); DECIDED

- **Source.** Income-tax Rules 2026 rule 205, Table Sl. 1 and 3 (read; research Z21_STATUTORY_RESEARCH_2026-12-20 A.3): for HRA, the landlord's name, address and PAN where the rent exceeds ₹1,00,000 in the year, and the relationship with the landlord; for home-loan interest, the lender's name, address and PAN.
- **The declaration** (migration 00127) takes the landlord's address, relationship and PAN, and the lender's address and PAN. A PAN of any holder type is accepted (five letters, four digits, a letter) and stored sealed with the field cipher (D4), bound to the company, the employee, the tax year and the party (`payroll.PartyPANContext`), with its last five characters for masked answers. It is never returned: reads show it masked. On a write, a PAN left out or null keeps the stored one, an empty string removes it, and a value replaces it. Each submission copies the particulars. An HR correction writes them the same way.
- **The threshold** is part of the tax rule (`landlordPanAbove`, default ₹1,00,000; configurable and lockable on Payroll › Settings › Statutory rules). A version without it asks for the PAN at any rent. The declaration answer carries it, so the form says when Form 124 asks for the PAN.
- **The reviewer** of a house-rent or home-loan proof sees the particulars of the latest submission and which are missing. DEFAULT (for the adviser under D-10): the landlord's name and address whenever rent is declared, and the relationship and PAN above the threshold; the lender's name, address and PAN always. Missing particulars are a warning and never block a decision: payroll may ask for information.
- **Not in this unit:** opening the sealed PANs for the quarterly TDS statement (Form 138's annexure) comes with Z-28.
- **Tests.** db 149; statutory TestLandlordPANThreshold; payroll TestForm124Particulars; web declaration.test.tsx (2), tax-proof-verification.test.tsx (1), statutory-rules-spec.test.ts (1); e2e payroll-pages "my tax declaration" and tax-proofs-pages.

## IMP-247 — Z-21f: a proof per 80C item and the earlier employer's tax (Form No. 122) proved like a section (D-10; KL-112 part); DECIDED

- **Source.** The design gives a proof card per declared item (DESIGN_SPEC_TAX_PROOFS.md, "Proofs"). Income-tax Rules 2026 rule 205: Form No. 124 is the evidence of each claim, and a mid-year joiner gives the earlier employer's salary and tax on Form No. 122 (research Z21_STATUTORY_RESEARCH_2026-12-20 A.3).
- **Per item** (migration 00128). A proof has an item: for 80C, one of the declaration's thirteen items, and empty for every other section. The proof is one per employee, tax year, section and item, and the item never changes. The declared amount of an 80C proof is that item's. A proof made before 00128 for the 80C items as one keeps the item `all` and still counts; no new one is accepted (the API answers 422 `/item`, the database 23514). The employee's list shows a card per declared item (and per item already proved), or one 80C entry with no item when none is declared. Runs add the verified 80C items together within the 80C cap.
- **The earlier employer's tax** is the section `previous`, declared under either regime when the declaration names an earlier employer. DEFAULT (for the adviser under D-10): once proofs are due, a run credits the tax the earlier employer deducted only as verified, like every other proved amount, under both regimes. Before then the declared amount counts, as before.
- **The words.** An 80C proof is named "80C · " and its item's words from the declaration (one list, now in `tax-proofs-logic.ts`); the earlier employer's is "Previous employer's tax (Form 122)".
- **Tests.** db 150; payroll TestTaxProofItems (new), with TestTaxProofs, TestTaxProofsInTDS and TestTaxProofsConcurrentFirstSubmissions updated for the item (TestTaxProofsInTDS now expects the earlier employer's tax to count only once verified); web my-tax-proofs.test.tsx (1 new), tax-proofs-logic.test.ts (1 new), tax-proof-verification.test.tsx (1 new); e2e tax-proofs-pages and real-API tax-proofs.

## IMP-248 — Z-21g: the tax proof notices, "Send reminders" and "Push to payroll"; bulk verification and changes after March by design (D-10; KL-112 resolved, KL-108 part); DECIDED

- **Source.** The design: "They've been notified with your comment" when a proof is sent back; the header actions "Send reminders" ("Reminder sent to 61 people" / "Proofs are due by 15 Jan 2027.") and "Push to payroll" ("Verified amounts applied" / "January TDS recalculated for {n} people.") (ProofVerification.dc.html L2253; DESIGN_SPEC_TAX_PROOFS.md). Its table is not selectable, so it has no bulk actions (spec, "Table").
- **Notices** (migration 00129). Asking for more and rejecting notify the employee (`tax.proof_needs_info`, `tax.proof_rejected`), in the app and by email unless they turned payroll email off. The title never carries the reason; the employee reads it on the proof.
- **Reminders.** `POST /payroll/tax-proof-reminders` (payroll.salary.manage, all branches) notifies (`tax.proof_reminder`, "Submit your tax proofs by {date}") everyone still employed with a submission for the year who has something declared without a proof under review or verified; a proof sent back or rejected counts as outstanding, and a proof of 80C as one (before Z-21f) covers every 80C item. Each reminder is recorded in `tax_proof_reminders`; the queue shows the last one and how many people a reminder would reach now. DEFAULT (for the adviser under D-10): at most one reminder a day for a tax year (409 `reminded_today`); none before the proofs-due date is set (409 `no_deadline`) or once the year is closed.
- **Push to payroll.** `POST /payroll/tax-proof-push` needs payroll.salary.manage and payroll.runs.manage (all branches). It computes again every computed, unapproved monthly or off-cycle run of the tax year whose declarations changed since it was computed, each audited as `payroll_run.computed`; drafts, approved runs and settlements are left alone. The answer names the runs and how many of their people have a verified proof. Without the push, those runs still show "declarations changed" and compute the same way.
- **By design.** Bulk verification: the design's table is not selectable; each proof is decided on its own, from its files. Changes after the March run is approved: refused (409 `year_closed`), since the year's TDS is final and Form 130 is issued from it. DEFAULT for the adviser under D-10; a correction after that goes through the adviser outside payroll.
- **Tests.** db 151 (and 16 for the audit names); payroll TestTaxProofNoticesRemindersAndPush; web tax-proof-verification.test.tsx (3 new); e2e tax-proofs-pages (the header) and real-API tax-proofs (the notice in Tara's notifications).

## IMP-249 — Z-22a: gratuity at settlement: employment type, days worked from attendance, forfeiture, interest; the fixed-term floor in the liability report (D-10, D-14; KL-103 part); DECIDED

- **Source.** The gratuity defaults of 2026-12-15 (BUSINESS_RULE_DECISIONS, BR-GRT-001 Q4 and the fixed-term, forfeiture and payment rows) on `STATUTORY_RESEARCH_2026-12-14_GRATUITY_2.md` sections 2, 3, 4 and 7; owner decisions D-10 (researched values approved, each configurable for the adviser) and D-14 (settlement heads, gratuity under the adviser's lock). The design: "Employment type" (Full-time, Contract, Intern) on Add employee and the profile (Employees.dc.html, Profile.dc.html), "Gratuity (fixed-term, n years pro rata)" on the settlement (Exits.dc.html) and the liability report's "Type" column, "Fixed-term" or "Permanent" (PayrollReports.dc.html).
- **Employment type** (migration 00130). `employees.employment_type`: full_time (the default), fixed_term with `contract_ends` (after joining), or intern; set by HR on Add employee and Edit details through `app.app_set_employee_employment`, with the record-edit checks, audited by field name. A fixed term qualifies for gratuity after one year (IR Code s.2(o)(c); SS (Central) Rules 2026 r.33(1)(a)) and is paid pro rata: the formula on its completed years, a part above six months counted as a year (r.33 proviso). DEFAULT (D-10, for the adviser): a part year of six months or less is dropped, as for permanent staff (the research finds it unsettled); a fixed-term employee who resigns before the term ends also needs one year (MoLE FAQ Q19); an intern follows the permanent rule. The type is the current one: the liability report does not read it as of an earlier day.
- **Days worked** for the fifth-year rule (BR-GRT-001 Q4): `app.gratuity_days_worked` counts, in the 12 calendar months before the exit (from joining), the days with a punch or an approved attendance correction, approved paid leave, and the weekly offs and published holidays outside approved unpaid leave. DEFAULT (D-10, for the adviser): lay-off and accident disablement are not recorded, so they do not count; paid maternity leave counts as paid leave. When attendance shows no day in the window the count is null: strict five years apply and the settlement asks for a manual review, as before. Payroll may enter the days instead (Compute again, "Days worked in the 12 months before exit"); the statement shows both.
- **Forfeiture** (s.53(6)). A manual entry on a termination only (422 `/gratuityForfeiture`): the amount, at most the gratuity worked out (422 `/gratuityForfeiture/forfeited`), its ground (damage, to the extent of the loss; riotous or disorderly conduct or violence; an offence involving moral turpitude) and a reason of 3 to 500 characters. The gratuity line shows the amount after forfeiture with the ground and reason in its basis; each computation with a forfeiture is audited as `settlement.gratuity_forfeited` with the ground. Never automatic.
- **Interest** (s.56(4)). When the pay date is after gratuity's due date (the LWD plus 30 days), the settlement adds simple interest on the gratuity paid, at the company's rate for the days late: line "Interest on gratuity paid late". DEFAULT (D-10, for the adviser): 10% a year (the 1987 notification under the 1972 Act that courts apply, carried by s.164(2)(a); the gazette was not read), always charged when late, since the employee-fault exception needs the authority's written permission that payroll cannot see; not salary for TDS.
- **Liability report.** Each row carries the employment type ("Type": Permanent, Fixed-term, Intern); a fixed term is payable after its one-year minimum; the rule shows both minimums.

## IMP-250 — Z-22b: the company's gratuity settings: coverage with its audited switch-off, whose rules apply, the fifth-year rule and the interest rate (D-10; KL-103 part); DECIDED

- **Source.** The gratuity defaults of 2026-12-15, Q5 (coverage) and the rules regime; research 2026-12-14 sections 8 and 9 (First Schedule, Chapter V; s.1(8); s.2(3); s.164(2)(a)); owner decision D-10 (every value configurable for the adviser, versioned and lockable).
- **Where.** Payroll › Settings, a "Gratuity" section, stored on `payroll_settings` (migration 00131), so each change is a version of the payroll area and an org admin's lock covers it (IMP-152).
- **Coverage.** On by default. Never switched off automatically (s.1(8)); switching it off needs a reason of 3 to 500 characters (database check and 422 `/gratuityCoverageReason`), and each change of coverage is audited as `payroll.gratuity_coverage_changed` with the new value. The section shows the most people employed on any day of the last 12 months (`app.gratuity_peak_headcount`), against the threshold of ten. While coverage is off, a settlement shows gratuity as a note with its amount and does not pay it (DEFAULT, D-10: contractual gratuity is a company decision payroll can still make outside the settlement), and the liability report says the figures are contractual or voluntary only.
- **Rules.** Central (the default: a central-sphere establishment or one with branches in more than one state), Maharashtra, Karnataka, Tamil Nadu, Telangana or another state, each with its status from the research. The choice names the rules; the Code's formula applies under all of them, so no amount depends on it.
- **The fifth-year rule** (BR-GRT-001 Q4) and the **interest rate** on late gratuity (s.56(4), 10% by default) are company settings here; the settlement reads them in place of the engine's defaults.
- **Tests.** db 153; payroll TestGratuityCoverageSettings; web setup.test.tsx (1 new), payroll-reports.test.tsx (1 new).


## IMP-251 — Z-22c: family members and nominations (EPF, gratuity, group insurance), HR's verification of the filed form, and the gratuity nominees on a death settlement (D-10, D-38; KL-103 resolved, KL-117 part); DECIDED

- **Source.** SS Code s.55 and the Central Rules r.32 as the gratuity research of 2026-12-14 reads them (section 7: a nomination among family members when there is a family, Form III in duplicate, verified and returned by the employer within 30 days); s.53(2) third proviso and r.31 (on death the gratuity goes to the nominees; a minor's share is deposited with the authority). Owner decisions D-10 (the researched values, configurable for the adviser) and D-38 (statutory onboarding items, nominations among them, follow the approved research). The design: Profile.dc.html "Family members" and "Nominations" (L2629 to L2630) and the drawers "Add a family member" and "Add or change a nominee" (L2697 to L2703), recorded in DESIGN_SPEC_PROFILE_CHANGES.md.
- **Family members** (migration 00132, `employee_family_members`). The design's fields: full name, relation (spouse, child, father, mother, sibling, other), date of birth (required, not after today), and optional gender, blood group, profession, nationality, mobile and address. The employee and HR managing their records add, change (with the version read) and remove them, saved at once as the design does. Records viewers read them; payroll does not. A member who is nominated is not removed (409 `nominated`). Audited as `employee.family_added`, `employee.family_updated` (by field name) and `employee.family_removed`, never with the values.
- **Nominations** (`employee_nominations`). For EPF, gratuity and group insurance, among the employee's own family members only. DEFAULT (D-10, for the adviser): s.55 lets an employee with no family nominate anyone; here such a person is added as a family member with the relation "other". Each purpose's shares add up to exactly 100%. A statement trigger enforces this at the database level, whoever writes, and the API answers 422 `/nominees`. Each member appears once per purpose. A nominee under 18 on the company's today needs a guardian's name and relation (422 `/nominees/{i}/guardianName`), as the design's note says. Saving replaces the whole nomination for the purpose; an empty list removes it. Audited as `employee.nomination_saved` with the purpose.
- **Filing and verification** (`employee_nomination_filings`). Saving files the nomination again and clears any verification. HR managing the records, never the employee themself, records that it verified the form and returned the duplicate ("Verify", audited `employee.nomination_verified`). Until then the screen shows the day it is due, 30 days after it was submitted. DEFAULT (D-10): the 30 days of r.32(3) apply to all three purposes. The nominee's Aadhaar is not collected here: Form III carries it on paper, which HR files. A nomination is not invalidated automatically when a family is acquired: HR asks for a new form.
- **Design deviations.** The design's drawer has "Nominee mobile" and "Nominee email". The nominee's contact is the family member's mobile, so email is not kept (data minimisation). The drawer takes one nominee at a time with a "Nominee is under 18" toggle; the screen instead edits a purpose's nominees together (shares must add up to 100% at once), and whether a nominee is under 18 comes from the date of birth on the company's today, never a toggle. Members also get Change and Remove, which the design does not draw, so a mistake can be corrected. The facts are a list (`ul`), not a definition list, for valid structure.
- **Settlement.** On a death, the settlement shows the gratuity nominees with their shares, marking minors, whose share is deposited with the authority (`app.gratuity_nominees`, to payroll and exit managers, never the employee). With no nomination the list is empty, and the gratuity goes to the heirs.
- **Where.** My profile › Family (`/me/profile/family`) and the HR profile's Family tab (records viewers read it, records managers change it and verify).
- **Tests.** db 154; employees TestFamilyAndNominations; payroll TestSettlementGratuityNominees; web family.test.tsx, employees.test.tsx (the Family tab) and settlements.test.tsx (the nominees on a death); e2e family.spec.ts.

## IMP-252 — Z-23a: a fixed pay day on a weekly off or holiday moves to the previous working day; rounding and one company pay day as decided (D-16 (6) to (8); KL-139 resolved); DECIDED

- **Source.** Owner decision D-16, 2026-12-20: (6) each component to the nearest rupee, half up, as built, kept as a setting; (7) a pay day on a weekly off or holiday moves to the previous working day, by the company calendar; (8) one pay day for the whole company, no branch-wise pay dates.
- **Built.** Migration 00133 redefines `app.payroll_pay_date_of`. The fixed day (a shorter month's last day when past it) moves back to the latest day that is not a weekly off of the company's week and not a company-wide published holiday. That is the calendar the last-working-day rule already used. It looks back at most 31 days; the last-working-day rule still stays within its month. Privileges and the reader `app.payroll_pay_date` are unchanged.
- **DEFAULT (D-10, for the adviser).** When the fixed day is early in the month, the previous working day may be in the month before (a fixed 1st on Saturday 1 May 2027 pays on Friday 30 April). Paying early never breaches a wage deadline; payroll can still give another date when it opens the run.
- **Wording.** Payroll › Settings says the fixed day moves to the working day before on a weekly off or holiday; the contract's PayDateRule says so too.
- **Tests.** db 155 (new) and 100 (the fixed 31st in February 2027 is now Friday the 26th); Go TestRunPayDateFromRule (a fixed 15th on Sunday 15 August 2027 is Friday the 13th); web pay-cycle-logic.test.ts.

## IMP-253 — Z-23b: unpaid leave approved or cancelled after a month is paid is charged or refunded in the next monthly run, one payslip line a month (D-16 (1); KL-101 in part); DECIDED

- **Source.** Owner decision D-16 (1), 2026-12-20: unpaid leave approved, or cancelled, after a month's run is approved is charged, or refunded, in the next run as a separate payslip line.
- **Built.** Computing a monthly run reads each person's approved or paid monthly lines of the 12 months before, with the salary parts each was paid from (`payroll_run_line_salaries`) and the unpaid leave each part charged. For each part, the change between that and the unpaid leave on its dates now is priced at its salary's daily rate for the month as it was paid, component by component, rounded as the run rounds. What approved later runs have already adjusted for the month is taken off (package `payrun`, `LeaveAdjustments`). Each month owed or owing is one earning, `LOP_ADJ`, named "Unpaid leave charged for Oct 2026" (below zero) or "Unpaid leave refunded for Oct 2026". It moves gross, taxable income, PF wages and the excluded part as the month itself would have. Migration 00134 adds:
  - `payroll_run_leave_adjustments`: per run, person and month, monthly runs and earlier months only, with parts of the amount's sign. It is written only by computing.
  - `payroll_run_lines.leave_adjustment`, the line's total.
  - A change that lets `LOP_ADJ` be the one earning below zero.
  - Approval refuses an adjustment another run has made since it was computed, in the database and as 409 `leave_adjusted`.
- **DEFAULT (D-10, for the adviser).**
  - Charges are limited to half the net pay without them, and to the month's regular pay, oldest month first; the rest waits for a later run (as D-16 (3) limits a back-dated decrease).
  - Refunds are paid in full.
  - Only the 12 months before are looked at; older changes are settled by hand.
  - Leave on days the person was not employed is never adjusted.
  - A line without recorded salary parts is taken as paid from its salary for the days employed.
  - The HRA exemption's year figures use the month's HRA and basic as paid; the late adjustment is not split back into them.
- **Not covered.**
  - A leaver's full and final settlement does not yet adjust earlier months; that is left in KL-101.
  - Leave approved for an earlier month after this run is computed but before it is approved reaches the run after it.
- **Contract and screens.**
  - The values of `PayslipItem` and `ReportItem` may be negative (SignedRupees).
  - The payslip and run line keep each month's line apart.
  - The year-to-date report shows one row, "Unpaid leave of earlier months".
  - The web's paise helpers now keep a negative's paise.
- **Tests.** Go payrun z23b_leave_test.go (red first); db 156 (new; red before 00134); Go TestLateUnpaidLeaveAdjusted (seen red with the loader switched off); web late-leave.test.tsx and late-leave-logic.test.ts (red first).

## IMP-254 — Z-23c: a back-dated decrease is recovered from later monthly runs, at most half the net pay a month, the rest carried forward and shown on the payslip (D-16 (3); KL-101 in part); DECIDED

- **Source.** Owner decision D-16 (3), 2026-12-20: a back-dated decrease is recovered from later runs, at most 50% of net pay in any month, with the rest carried forward, shown on the payslip. It replaces IMP-093's rule that a decrease is never recovered.
- **Built.**
  - **Engine.** The arrears engine (package `payrun`) now returns a month owed less than it was paid as a negative arrear. Its taxable, PF-wage and excluded parts have its sign.
  - **The payslip line.** Compute recovers each month as its own earning below zero, `SAL_REC`, "Excess salary recovered for Oct 2026". Gross, PF wages and taxable income fall as they would have in the month.
  - **The cap.** Late unpaid leave charges (IMP-253) and recoveries share one room: half the net pay without them, and at most the month's regular pay. They are taken oldest month first, and a month's leave before its recovery.
  - **Carry-forward.** A capped recovery takes its parts in proportion, and its payslip line says what is left, for example "(₹45,000 left)". Only what was recovered is stored, so the next run works the month out again, less what approved runs have recovered.
  - **Migration 00135.**
    - `payroll_run_arrears` rows and their prior may be below zero, with parts of the row's sign.
    - `payroll_run_lines.decrease_recovered` holds the line's total.
    - `SAL_REC` may be below zero, as `LOP_ADJ` may. 00036's approval check (prior unchanged) applies as it is.
  - **The arrears list.** It shows a recovery as "−₹1,000 recovered for Mar 2026", tagged "Recovery", never section 89 relief.
- **DEFAULT (D-10, for the adviser).**
  - The half of the net is worked out on the month's net without the charges, and charges never take more than the month's regular pay.
  - Recovering through a negative earning lowers the month's PF wages and taxable income, as the decrease would have in the month itself. Tax already deducted for the earlier month is not reworked separately; the year's projection takes the lower income.
- **Not covered.** A leaver's full and final settlement pays arrears owed only; a decrease not yet recovered when someone leaves is left in KL-101, with late unpaid leave in a settlement.
- **Tests changed by the decision.** payrun `TestArrearsNeverRecoverADecrease` became `TestArrearsRecoverADecrease`. `TestComputeRefusesNegativeArrears` became `TestComputeRefusesEmptyArrears`, since an empty arrear is still refused. Both now encode D-16 (3) in place of IMP-093's rule, and each carries a comment that says so.
- **Tests.** payrun z23c_recovery_test.go (red first); db 157 (new; red before 00135); Go TestBackDatedDecreaseRecovered; web arrears.test.tsx (red first).

## IMP-255 — Z-23d and Z-23e: arrears on the payslip a line a month, named with the tax year; a mid-month revision's parts shown with dates, days and salary (D-16 (4), (5); KL-101 in part); DECIDED

- **Source.** Owner decision D-16, 2026-12-20: (4) arrears are shown on the payslip split by month and by tax year, for relief on arrears; (5) a month with a mid-month revision shows both parts on the payslip, with dates and amounts.
- **Arrears (Z-23d).**
  - A monthly run pays each month's arrears as its own `ARREARS` earning, oldest first, named "Salary arrears for Mar 2026 (tax year 2025-26)". IMP-093 paid one line, "Salary arrears".
  - A settlement's statement splits them the same way.
  - The year-to-date report keeps one row for each such code, under a plain name: "Salary arrears", "Excess salary recovered", "Unpaid leave of earlier months". The month view lists each line.
  - The Arrears tab's note says each month is paid as its own earning.
- **Revision parts (Z-23e).**
  - Each salary part of a line (00037) keeps the salary it paid, its components prorated (migration 00136, `payroll_run_line_salaries.amount`; null for parts computed earlier). The parts add up to the salary paid.
  - The run line, the register and the payslip return `salaryParts` (dates, paid days, salary).
  - The payslip page and its PDF show "Salary in parts" when a month has two or more.
- **Contract.** `SalaryPart` (its salary is `value`: the contract rules keep `amount` for billing); `salaryParts` on `PayrollRunLineDetail` and `Payslip`.
- **Tests changed by the decision.** payrun `TestComputePaysArrears` and Go `TestArrearsFromBackDatedRevision` now expect a named line a month in place of one "Salary arrears", per D-16 (4). Each says so in a comment.
- **Tests.**
  - payrun z23d_split_test.go and z23e_parts_test.go; settlement z23d_arrears_test.go (all red first).
  - db 158 (red before 00136).
  - Go TestMidMonthRevisionPartsShown (seen red with the parts left off the response) and TestPayslipPDFShowsSalaryParts (red first).
  - Web salary-parts.test.tsx and late-leave-logic.test.ts (red first).

## IMP-256 — Z-23f: a leaver's late unpaid leave and back-dated decrease are settled in the full and final settlement (D-16 (1), (3); KL-101 in part); DECIDED

- **Source.** Owner decision D-16, 2026-12-20: (1) late unpaid leave is charged or refunded in the next run; (3) a back-dated decrease is recovered from later runs, at most 50% of net pay a month. For a leaver the next run is the settlement.
- **Built.**
  - **Computing.** Computing a settlement loads the leaver's late unpaid leave (as a monthly run does, IMP-253) and keeps negative arrears (IMP-254). The final month is worked out by the payroll engine with them. Refunds are paid, and charges and recoveries are negative wage earnings of the final month, within half its net pay, oldest month first.
  - **The settlement statement.** It shows each as its own line, named for its month. The statement's taxable income falls by their taxable parts, and its PF wages by their wage parts.
  - **What is stored.** The applied adjustments and recoveries are stored on the settlement run.
  - **Migration 00137.** A settlement may hold late unpaid leave adjustments, for months before its own, as a monthly run may; an off-cycle run still holds none. Its statement lines may be below zero for `LOP_ADJ` and `SAL_REC` earnings only.
  - **Approval.** It refuses an adjustment or arrears another run has made since (409 `leave_adjusted`, `arrears_changed`).
- **DEFAULT (D-10, for the adviser).** No run follows a settlement, so what half the final month's net cannot take is shown as receivable ("Receivable: late unpaid leave and excess salary not recovered"), as the notice shortfall is. Payroll recovers it outside the run.
- **Tests.** settlement z23f_adjust_test.go (red first); db 159 (red before 00137); Go TestSettlementSettlesLateLeaveAndADecrease.

## IMP-257: Z-24, a CTC under a statutory change, and the disability ESI ceiling (D-16b; KL-140, KL-143); DECIDED

- **Source.** Owner decision D-16b, 2026-12-20:
  - CTC holds the employer's EPF and EPS, the employer's ESI where covered, and the gratuity provision; EDLI and the PF admin charge stay outside CTC.
  - When a statutory ceiling or rate changes, the CTC stays fixed. The system lists every affected CTC-basis salary with the old and new gross and take-home. Payroll confirms the revisions in one step, from the change date, and nothing changes without that confirmation. Payroll may leave people out; they keep their gross while their CTC rises.
  - The ₹25,000 ESI ceiling for a person with a disability is used.
- **Built.**
  - **Disability.** Recording a salary on a with-employer-costs structure reserves the employer's ESI to the disability ceiling when the employee is a person with a disability. The ESI rule's `DisabledCeiling` is a dated, provisional value.
    - Whoever records salaries learns only that fact, through `app.payroll_esi_disabled` (00138). It is taken from the professional-tax class "disability", which the run already uses for ESI.
    - The salary preview is not for a person, so it uses the general ceiling.
  - **The review.** `GET /payroll/ctc-review?effectiveFrom=` lists every salary that is in force on the date, on a structure that holds the employer's costs, from before the date, for a person who has not left, and whose gross the rules from that date would change. For each it shows:
    - The gross and take-home now and after. Take-home is the gross less the employee's PF and ESI by the new rules, before professional tax and income tax.
    - The annual CTC the current gross would cost if left out.
    - The caller's own salary, marked.
  - **Confirming.** `POST /payroll/ctc-review` names the people payroll confirms.
    - The server works the list out again and refuses anyone not on it (409 `review_changed`), at least one is needed (422), and nobody revises their own salary (403).
    - Each revision is a new salary from the date, at the same CTC and structure, split by the rules from the date, through the same insert as a manual revision (one per date, under the salary lock).
    - The review is audited as `employee_salary.ctc_review_viewed`, and each revision as `employee_salary.ctc_revised`.
  - **Web.** Salary structures gains a tab, "After a statutory change", for those who manage salaries. It has the date, the table with a checkbox for each person (everyone but oneself picked), the reason and "Revise N salaries".
- **DEFAULT (D-10, for the adviser).**
  - A person left out is not revised. The stored CTC stays, and the review shows what their gross now costs.
  - Take-home in the review leaves out professional tax and income tax.
  - The change date is entered by payroll. The listed rules are the dated statutory values; the PF wage ceiling of ₹25,000 is from 17 Sep 2026 (00090).
- **Tests.**
  - db 160 (red before 00138); the catalogue fingerprint is 615.
  - Go TestCTCSalaryUsesTheDisabilityESICeiling (seen red with the ceiling off) and TestCTCReviewAfterAStatutoryChange (red before the route existed).
  - Web ctc-review.test.tsx (red first).

## IMP-258: Z-25, loans on the reducing balance, recovery at exit and the cheap-loan perquisite (D-17; KL-105, KL-142, LOAN-003); DECIDED

- **Source.** Owner decision D-17, 2026-12-20 (items 1 to 7). Item (2), payroll alone approves, and items (1), (5) and (6) were already built (IMP-108, IMP-164, IMP-165); this unit builds (3), (4) and (7).
- **Built.**
  - **Schedule (D-17 (4)).** `loanplan.Schedule` lays a plan out month by month on the reducing balance: each instalment pays the month's interest on the opening balance (a twelfth of the yearly rate, to the paisa, half up), then principal; the last instalment is what is left, so the schedule sums to the plan's total. Every loan in the API carries `schedule` (month, period once approved, opening, interest, principal, instalment, closing). My loans shows it in a "Repayment schedule" dialog with "Download (CSV)", built in the browser.
  - **Early repayment (D-17 (4)).** Settling in a run owes the opening balance of the first instalment not fully recovered, plus that month's interest, less what was recovered of it (`loanplan.DueBy`). Before D-17 each recovery counted towards principal and interest in proportion; the unit test was updated with a comment saying so (5099965 paise, was 4999806).
  - **At exit (D-17 (3)).** The settlement charges interest only to the last working day (its share of the month's days). What the final pay cannot cover stays the settlement's receivable (IMP-125). Approving a settlement with a loan receivable notifies those who manage exits (`settlement.loan_owed`, 00139, position 70), with no amount or name in the title.
  - **Perquisite (D-17 (7), D-10).** A statutory rule family, `loan_perquisite`, versioned and confirmed like the others: the threshold and an optional benchmark rate. The run gives each person the month's perquisite: when their loans' balances at the month's start add up to more than the threshold, each loan's balance at the benchmark rate less the rate charged, for a twelfth of a year (`loanplan.Perquisite`). It is added to taxable pay, stored on the run line (`loan_perquisite`), never paid, and the payslip (web and PDF) says so when it is not zero. Form 130's Part C adds it as "value of perquisites, section 17(2)", apart from the salary paid; the earnings not taxable stay the earnings paid less the taxable salary paid (found in self-review: without this they went below zero by the perquisite).
- **DEFAULT (D-10, for the adviser).**
  - The threshold is ₹2,00,000 from 1 Apr 2026, read from secondary sources only (Income-tax Rules 2026 r.15, as reported by taxscan.in and vialtopartners.com; tag S). It was ₹20,000 before.
  - **No benchmark rate is set:** SBI's rate as on 1 April 2026 could not be read from SBI (sbi.bank.in timed out and then answered 404). Until payroll or the adviser enters it as a new version, no perquisite is valued. The rules screen says "None set: no perquisite valued".
  - The month's balance is the principal owed at the month's start (the largest that month). Advances count with loans towards the threshold.
  - The perquisite is taxed in its month only; the year's projection does not assume the balance stays.
  - The settlement's share of the month is the last working day over the month's days.
- **Not built here (Z-25d).** The exemption of a loan for medical treatment of a specified disease, and the perquisite for a settlement's part month (a settlement values none yet); next unit.
- **Tests.**
  - Go unit: filings TestForm130LoanPerquisite (red first); loanplan TestSchedule and the rows in z25a_schedule_test.go, TestDueWhenSettling (updated), TestOpening, TestPerquisite; payrun TestLoanPerquisiteIsTaxedNotPaid; statutory TestLoanPerquisiteDefault, TestLoanPerquisiteFamily (red first), TestDefaultsSeed (seed now in 00139).
  - Go integration: TestLoanOnTheReducingBalance, TestLeaversLoanSettledToTheLastWorkingDay (red before 00139: the notice type did not exist), TestLoanPerquisiteInTheRun (red: 422 before the family, 500 before the column).
  - db 161 (red before 00139).
  - Web: loans.test.tsx, the schedule dialog and CSV (red first); statutory-rules-spec.test.ts, the family (red first); loan-perquisite.test.tsx, the payslip (red first). Browser: payroll-pages.spec.ts opens the schedule.

## IMP-259: Z-25d, the loan perquisite's medical exemption and a settlement's part month (D-17 (7), D-10; KL-105); DECIDED

- **Source.** Owner decision D-17 (7), 2026-12-20: the cheap-loan perquisite follows D-10 (researched rules, configurable, confirmed by the adviser). Research (secondary): under the Income-tax Rules 2026 a loan for the medical treatment of a disease Rule 18 specifies has a nil perquisite value, except the part reimbursed under medical insurance (cleartax.in; KPMG flash alert 2026-081; RSM India on the draft rules). The final rule text was not read.
- **Built.**
  - **The rule.** `loan_perquisite` gains the required switch `medicalExempt`, true by default (00140 re-seeds the defaults and adds the key to any company version; a version confirmed before shows as not confirmed, since the adviser has not seen the switch). The rules screen shows it.
  - **The loan's terms.** `loan_perquisite_terms` (00140): medical, insurance reimbursed and a reason, written by those who manage salaries in every branch, never for their own loan (a definer trigger), never deleted; the borrower and payroll readers read it. `PUT /payroll/loans/{loanId}/perquisite-terms` (audited `loan.perquisite_terms_set`): insurance only on a medical loan and never above the principal (422); a rejected or cancelled loan, 409 `not_open`. Every loan carries `perquisiteTerms` (null until set). Payroll's Active loans table has "Tax terms" and shows "Medical: no perquisite" or the insured part.
  - **Valuing.** While the rule exempts medical loans, a medical loan is valued on its insured part only (`min(balance, insured)`); its whole balance still counts towards the threshold.
  - **Settlements.** A settlement values the month's perquisite for the share of the month to the last working day (`loanplan.PartOf`), adds it to the settlement's taxable income for TDS and stores it on the line.
  - The settle dialog and the contract no longer say interest not yet due is waived; they say the run recovers the principal and that month's interest (D-17 (4)).
- **DEFAULT (D-10, for the adviser).** The exemption is on by default; a medical loan counts towards the ₹2,00,000 threshold; payroll records the insurance reimbursed by hand from the employee's evidence; the part month is the last working day over the month's days.
- **Tests.**
  - Go unit: statutory TestLoanPerquisiteMedicalSwitch (red first; TestLoanPerquisiteFamily's canonical text updated with a comment); loanplan TestMedicalLoanPerquisite, TestPartOfMonth (red first).
  - Go integration: TestMedicalLoanPerquisite and TestSettlementPartMonthPerquisite (red: 404 before the route, 0.00 before the settlement valued it). TestLoanPerquisiteInTheRun sends the switch (comment).
  - db 162 (red before 00140); test 10's fingerprint 616 and test 16's audit list (comments).
  - Web: payroll-loans.test.tsx, "A loan's tax terms" (red first); statutory-rules-spec.test.ts, the switch (red first).

## IMP-260: Z-26a, a claim type's business limit per km, night or day (D-18 (1); KL-106); DECIDED

- **Source.** Owner decision D-18 (1), 2026-12-20: each claim type may carry an optional business limit per km, night or day; a claim above it can be submitted but is flagged, and approving the excess needs a reason. No limits by default.
- **Built.**
  - **The type.** `claim_types.rate_unit` (km, night, day) and `rate_amount`, both or neither (00141). In the contract this is `businessLimit {unit, perUnit}`. The names `rate` and `amount` are reserved for project billing data by the contract rules. Payroll's "Edit claim type" has "Business limit" and "Rate (₹)". Leaving `businessLimit` out of an update removes it, because the update replaces the whole type.
  - **The claim.** A claim of a rated type gives `quantity`: required for one (422 /quantity required), refused for others (422 not_rated). The database copies the type's rate onto the claim as filed, so a later change leaves it alone. `rate_excess` is a generated column: amount minus round(rate × quantity, 2), never below zero. The claim is never refused for an excess. The claim form shows "At most ₹X a night" and the excess before sending.
  - **Approving the excess.** The manager's approval of a claim with an excess needs a comment (422 /comment excess_reason), stored as `manager_excess_reason`. Payroll's verification needs `excessReason` (422 /excessReason required), stored as `payroll_excess_reason`. The database requires each reason by CHECK, sets each only at its own step, and keeps it from then on. The claims table shows "₹X above the limit". The claim's record shows the rate, what it allows and both reasons.
- **DEFAULT (engineering, for the owner at UAT).** Both approvers give a reason (D-18 says "approving the excess needs a reason"; each approval approves it). The quantity has two decimals, up to 100,000. What the rate allows is rounded half up to the paisa. Per-type monthly or yearly limits (IMP-111) are unchanged and still refuse.
- **Tests.**
  - claimplan TestRateExcess (red first).
  - db 163 (red before 00141); test 10's fingerprint 617 (comment).
  - Integration TestClaimRates (red against the old handler: BAD_RATE was accepted).
  - Web claim-rates.test.tsx (red first: the type's limit, payroll's reason, the quantity and the manager's reason).

## IMP-261: Z-26b, payroll sends a claim back with a note (D-18 (2); KL-106); DECIDED

- **Source.** Owner decision D-18 (2), 2026-12-20: payroll may send a claim back to the employee with a note.
- **Built.**
  - **Sending back.** `POST /payroll/reimbursements/{claimId}/send-back` with a `note` of 3 to 300 characters (audited `reimbursement.sent_back`; the claimant is told by `claim.sent_back`). It applies only to a claim waiting for payroll (409 not_pending), never one's own (403), and only for those who manage salaries in every branch.
  - **The status.** Migration 00142 makes the claim `sent_back`, with the note, who sent it and when, stamped by the database. It is final, like a rejection: it cannot be verified or withdrawn. It no longer counts against a type's yearly or monthly limit.
  - **Claiming again.** The employee opens the claim, reads the note and chooses "Claim again". The form is filled from the old claim (type, date, amount, purpose, project, quantity). Bills are uploaded again. The new claim names the one it replaces (`replacesClaimId`): only the caller's own claim that was sent back (422 not_sent_back), and only once (409 claimed_again, and a unique constraint). It takes the usual route: manager first where the company says so, then payroll. Both claims show the link: "Claimed again as …" and "Claims again …".
  - Payroll's To verify list has "Send back" beside Reject and Verify. Payroll's list filters by `status=sent_back`.
- **DEFAULT (engineering, for the owner at UAT).** A sent-back claim is closed rather than reopened for editing. Claiming again goes through the manager again when the route requires it, because the amount or the bills may have changed. Only payroll sends back; the manager's step keeps approve or reject.
- **Tests.**
  - db 164 (red before 00142).
  - Integration TestClaimSendBack (red: 404 before the route, then the checks).
  - Web claim-send-back.test.tsx (red first).

## IMP-262: Z-26c, a bill threshold per claim type (D-18 (3); KL-144); DECIDED

- **Source.** Owner decision D-18 (3), 2026-12-20: a per-type bill threshold, falling back to the company-wide Rs 500.
- **Built.**
  - **The column.** `claim_types.bill_threshold` (00143): null means the company's `claim_settings.bill_threshold`, and the value must be from zero to Rs 10,00,000. It is set by the settings holder.
  - **The database guard.** The upload guard (00079's `reimbursement_claim_settings_guard`, replaced) takes the type's threshold first.
  - **The API.** It checks the same rule (claimplan `Settings.ThresholdFor`), and the refusal names the type and its threshold. Claim types carry `billThreshold` (null for the company's).
  - **The screens.** Payroll's "Edit claim type" has "Bill upload above (₹)", where empty means the company's. The claim form asks for an upload above the chosen type's threshold.
  - **Updates.** Leaving `billThreshold` out of an update returns the type to the company's (the update replaces the whole type).
- **DEFAULT (engineering, for the owner at UAT).** A threshold of zero means every claim of the type uploads a bill. The threshold applies to claims submitted from the change on (as the company's does, IMP-166).
- **Tests.**
  - claimplan TestTypeBillThreshold (red first).
  - db 165 (red before 00143).
  - Integration TestClaimTypeBillThreshold (red against the old handler).
  - Web claim-type-threshold.test.tsx (red first).

## IMP-263: Z-54, backup and point-in-time restore kit, runbook and first drill (D-34; NFR-005); DECIDED

- **Built.**
  - `ops/backup/`: `base-backup.sh`, `wal-archive.sh`, `wal-restore.sh`, `restore-pitr.sh` and `drill.sh`.
  - The runbook and drill record: `docs/operations/BACKUP_AND_RESTORE.md`.
- **First local drill passed (2026-12-20).** The base backup took 3 s and the restore to the target time 44 s. All 12 checks passed, including the refusals (wrong key, tampered backup, non-empty folder, conflicting WAL).
- **DEFAULT (engineering, for the owner).**
  - Encryption is AES-256-CBC with PBKDF2 from a key file (no new dependency: openssl), plus SSE-KMS and object lock on AWS.
  - The retention is 35 days of base backups.
  - `archive_timeout` is 300 s, for an RPO of 15 minutes or less.
  - The daily backup runs at 01:30 IST.
- **Test first.** The drill is the acceptance test. Its first runs failed on two script defects, both fixed: the client-tools folder lookup on Windows, and the script folder when run as `bash drill.sh`. One expectation of my own was corrected: the backup holds three files, not two (PostgreSQL's `backup_manifest`). The real-hosting drill waits for D-35.

## IMP-264: Z-53, committed idempotency keys and enqueue only through app.enqueue_job (KL-114, KL-39); DECIDED

- **Idempotency (KL-114).**
  - **What changed.** Every write transaction of a keyed request (`db.Tenant.Do` in Write mode) now calls `app.idempotency_mark_committed` just before it commits, in the same transaction; the middleware passes the key through the request context (`db.WithIdempotencyMark`).
  - **After a crash.** Suppose the process dies after the commit but before the answer is stored. A retry within the lease gets 409 `idempotency_in_progress`. After the lease it gets 409 `idempotency_outcome_unknown` ("This request was already carried out; refresh to see the result"), and the request never runs again.
  - **Release.** It keeps a committed key, and frees its lease so the retry hears the answer at once.
  - **Uncommitted keys** behave as before.
  - **The contract.** The IdempotencyKey description names the new 409.
- **The job queue (KL-39).**
  - `acube_app` no longer holds INSERT on `river.river_job` or its sequence.
  - It queues only through `app.enqueue_job` (definer). That function writes a fresh job: available or scheduled, attempt 0, the default queue and priority, no tags, 1 to 25 attempts, a dotted lower-case kind of at most 64 characters, and arguments as a JSON object of at most 64 KiB. For a unique job already waiting it returns null.
  - **Why not a trigger.** A trigger on `river.river_job` was tried first and refused by TestTheRiverSchemaMatchesRiversOwnMigrations: schema `river` must stay exactly River's own, for upgrades.
  - **db test 39.** It pinned P09 D-2 (`acube_app` holds INSERT); it is updated with a comment to the narrower grant.
- **Tests.**
  - db 166 (red before 00144).
  - Go TestIdempotencyCommittedKeyIsNeverRunAgain (red: the key was never marked).
  - The jobs integration package, including the River schema check.
  - db tests 39, 40, 85, 129 and 134.
- **Observed, not caused by this change.** TestRefusedSignInsTakeTheSameTime failed once inside the full authn run under machine load ("a correct password was held back: 323 ms"). It passed in 4 of 5 runs alone. It is a timing threshold, recorded for Z-56.

## IMP-265: Z-42, retention terms confirmed and locked by the legal adviser, and the dashboard reminder (D-19; KL-173, KL-176); DECIDED

- **Source.** Owner decision D-19 (2026-12-20): the retention rules as built are the default. The terms are editable on screen and locked by the legal adviser with D-10's confirm-and-lock control. The admin dashboard reminds while no period is set.
- **Built (migration 00145).**
  - **The adviser's permission.** `privacy.retention.confirm` is a sensitive permission. No default role holds it; the Organization admin may assign it, for example through a custom "Legal adviser" role.
  - **The terms.** `retention_terms` holds a company's own covers text, legal basis, date basis (for a setting) and a recommended period, shown only as a suggestion. Without a row, the platform default applies.
  - **The erasure documents.** `retention_erasure_documents` holds the document types an erasure and the documents category remove (default: the seven of 00089). It never includes the Aadhaar card. The purge and the erasure now read the company's list (`app.personal_document_types(p_tenant)`).
  - **The confirmation.** `retention_terms_confirmations` records the adviser's confirm-and-lock: the SHA-256 of the terms they read. It is append-only.
  - **The lock.** Until the adviser confirms, the settings holder edits the terms. Once confirmed, only the adviser does, and each change of theirs stays confirmed (a new confirmation row). The settings holder then gets 403 `retention_terms_locked`.
  - **Not locked.** The retention periods themselves stay the company's setting: area retention, versioned, with org-admin lock.
- **The API.** It serves `RetentionSettings.terms` (fingerprint, documents, who confirmed and when, canEdit, canConfirm) and each category's `recommendedMonths` and `customised`. Three operations: `PUT /retention-settings/terms/{category}`, `PUT /retention-settings/erasure-documents` and `POST /retention-settings/confirm`.
- **The screens.**
  - Settings › Data retention shows "Owner-approved; awaiting legal adviser confirmation" or "Confirmed by … on …".
  - An adviser who has not yet confirmed sees "Confirm and lock the terms".
  - Each category has "Edit terms" while editable, and its suggested period.
  - "Documents an erasure removes" offers checkboxes.
  - The dashboard shows a reminder to whoever holds `organization.settings.manage` (all branches) while every period is unset.
- **DEFAULT (engineering, for the owner and the adviser).**
  - "The list of kept records" is editable as each kept category's texts; which categories are statutory stays the platform's (moving one would need a period field). The adviser can ask for that change.
  - The retention periods are not part of the lock.
- **Not in this unit: Z-42b.** The former-employee picker on Data erasure shows the latest 1,000 exits; a server-side search is still to build (KL-174).
- **KL-176.** The deny-list of runtime roles for the purge mark stays, pinned by db test 113. Accepted as recorded, with no change.
- **Tests.**
  - db 167 (red before 00145).
  - Go TestRetentionTermsConfirmAndLock.
  - Web `retention-terms.test.tsx` and `retention-reminder.test.tsx` (red first).
  - The privacy.test.tsx fixture gained the required `terms` (a comment says so).
