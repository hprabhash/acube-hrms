# ADR-008: Roles, permissions and tenant isolation

- **Date:** 2026-12-05
- **Status:** Accepted by the project owner, 2026-12-05
- **Deciders:** Project owner

## Context

Tenant isolation must be enforced in the backend on every query, job, export, file and cache key, and tested. A user belongs to one company (`BR-AUTH-002`). Platform admins are separate from org admins (X-14). Permissions have scopes: own, team, project, branch, all ([ROLE_PERMISSION_MATRIX.md](../../docs/product/ROLE_PERMISSION_MATRIX.md)).

## Options for isolation

1. **Shared schema with a `tenant_id` column**, checked by the application only.
2. **Option 1 plus PostgreSQL row-level security** as a second barrier.
3. **Schema per tenant.**
4. **Database per tenant.**

## Decision

Option 2.

- **Tenant from the session only.** The tenant comes from the signed-in user's account, never from a URL, header or body. A tenant-scoped URL has no tenant segment.
- **Every tenant table has `tenant_id`.** Primary keys are UUIDs; foreign keys between tenant tables include `tenant_id` (`(tenant_id, id)` composite keys), so a row cannot reference another tenant's row.
- **Every query filters by `tenant_id`.** Store functions take the tenant as a required typed argument. A CI check flags queries without the filter (ADR-004).
- **Row-level security** is enabled on every tenant table. Each request runs in a transaction that sets `app.tenant_id` with `SET LOCAL`. The application role cannot bypass the policies. If the setting is missing, the policies return no rows.
- **Platform zone:** platform admins are a separate table and sign in to platform routes only. Platform operations that touch tenant data use a separate, audited code path and database role.
- **Background jobs** carry the tenant explicitly and set it the same way before touching data.
- **Files and caches** use the tenant in the object key and cache key (ADR-010).

## Decision for permissions

- Permissions are fixed codes defined in code (for example `leave.request.approve`). Roles map to permissions; the default role set is in the matrix. Tenants may define custom roles (owner decision D-02b, 2026-12-20; built in Z-12, IMP-239).
- Each permission check passes the permission, the scope and the target record to one policy function per module. Handlers never check role names.
- The menu the web app shows comes from the API's permission list for the user, but every API call checks again.

## Rationale

Shared schema is the simplest to run and migrate at expected scale. Row-level security means a forgotten filter returns nothing instead of another company's data.

## Consequences

- Each request needs a transaction to scope `SET LOCAL`, which reduces pooling flexibility a little.
- Every endpoint gets a cross-tenant denial test: a user of tenant A asks for a record of tenant B and gets `404`, never the data.
- Reports and exports run through the same scoped store functions.

## Security

This ADR is the main control for the risk "data from one company is shown to another" (R-05). Prompt 06 adds the threat model and the BOLA/IDOR test plan.

## Performance

Indexes lead with `tenant_id`. Row-level security policies are simple equality checks, which the planner handles well. Prompt 11 measures it.

## Revisit when

A tenant needs physical separation by contract or law; or one tenant's size dominates the database.

## Amendment 1 (Prompt 06, 2026-12-06): bound tenant context, credential protection and role delegation

Owner decisions D1, D2 and D18, and the role-delegation decisions of 2026-12-06, change three parts of this record. The detailed design is [docs/security/TENANT_CONTEXT_DESIGN.md](../../docs/security/TENANT_CONTEXT_DESIGN.md).

1. **Tenant context.** The custom setting `app.tenant_id` is no longer the source of the tenant. Row-level security reads a binding that only owner-controlled functions can create. Each function checks a credential the database can verify itself: a raw session or one-time token, or an HMAC assertion signed by the identity module. A transaction is bound once, at its start, and the binding ends with the transaction. This closes DB-10.
2. **Roles and credentials.** A fourth runtime role, `acube_auth`, serves the identity steps before a session exists, through named functions only. `acube_platform` has no table privileges and uses named, audited, two-step-gated functions. No runtime role writes credential or role-grant rows directly. Functions that act on another user check the caller's permission codes inside PostgreSQL.
3. **Permissions.** Permission codes stay fixed and defined in code. They are also seeded in `app.permission_codes`, and a CI check keeps the two in step. Each role grant now has a kind:
   - `use` authorizes operations and data, as before;
   - `may_assign` only authorizes assigning roles that contain the code.

   Organizations change the permissions of existing roles (RBAC-003). Creating, changing and retiring custom roles was decided by D-02b (2026-12-20) and built in Z-12 (IMP-239): an organization administrator only, a second administrator for a sensitive permission, checks by permission and never by role name.

   **Delegation rules (approved business rules, enforced in PostgreSQL):**
   - an assigner may grant a role only if they hold `may_assign` for every code in it; otherwise the whole assignment is refused;
   - nobody changes their own roles;
   - the company always keeps at least one active organization-admin-equivalent user (the canonical definition is in Amendment 4);
   - invitations are re-checked against the granter's current rights when accepted;
   - changes are serialized per company and audited.

   The default `org_admin` holds `may_assign` for every tenant code and only the `use` grants in the role matrix, so the default roles keep the approved separation of duties. Amendments 2 to 4 add two-person approval, because an admin could otherwise bypass that separation through a second account. Each migration that adds a tenant code states its delegation default; there is no wildcard.

## Amendment 2 (Prompt 06, 2026-12-07): sensitive-role approval, dominance, branch scope and bootstrap administrators

These owner decisions are approved business rules, enforced in PostgreSQL. API and frontend checks are usability aids only. Detail is in TENANT_CONTEXT_DESIGN.md sections 11.7 to 11.11.

1. **Sensitive codes.** `employees.bank.*`, `employees.records.*`, `employees.documents.*` and `projects.billing.*`. Every new code must be classified explicitly in the migration that adds it; there is no default either way.
2. **Second approver.**
   - Granting a role whose `use` rights include a sensitive code needs approval by a different, active organization-admin-equivalent user, who is neither the requester nor the target. Amendment 3 extends the triggers to admin-equivalence and sensitive `may_assign`, and Amendment 4 to branch widening and account recovery.
   - The approval is bound to the exact target, role and role permission version. Any change invalidates it.
   - Rights are re-checked at approval and at invitation acceptance.
   - Revocation is immediate and needs no approval.
   - Under the default matrix, granting `hr`, `org_admin` or `finance_viewer` (which holds `projects.billing.view`) therefore needs approval.
3. **Single-admin companies.** No self-approval, no timeout, no emergency bypass. Sensitive grants stay pending until a second admin exists.
4. **Bootstrap exception, narrowly scoped.** The default `org_admin` grant needs no tenant approval in exactly two cases:
   - the first administrator created with the company;
   - a second administrator created through `admin_request_second_admin` (by the sole admin) and `platform_fulfil_second_admin_request` (by a different, verified platform admin).

   The second case is backed by a dedicated authorization record and re-checked at acceptance. If a check fails, the grant falls back to the ordinary approval.
5. **Dominance.** Acting on another user means revoking a role, disabling, revoking sessions, or (later) resetting an authenticator, unlocking or changing an email. It needs the actor's `may_assign` rights to cover every code the target holds, or, for revoking a role, every code in that role. Nobody may do these things to themselves.
6. **Branch scope.** An assigner may grant all branches only if their `access.roles.assign` grant covers all branches. Otherwise they may grant only branches within their own scope. This is checked independently of `may_assign`.
7. **Company creation.**
   - The platform creates only the seeded default role set; there is no role input.
   - The first admin's invitation can be re-issued only to the same person, only while no admin is active, with rate limiting and audit.
   - Platform functions never receive invitation tokens; tokens go only to the encrypted mailer outbox.

**Residual risk R-DEL-1** is stated once, in TENANT_CONTEXT_DESIGN.md section 11.7: the application enforces distinct accounts, not distinct people, and the second-admin bootstrap relies on the platform admin and an email comparison.


## Amendment 3 (Prompt 06, 2026-12-07): indirect escalation and repeatable bootstrap

1. **Approval triggers.** Second-admin approval is required whenever a grant, role edit, permission change, branch change, bulk operation or invitation would, judged by the resulting effective state:
   - make a user organization-admin-equivalent;
   - add `may_assign` for a sensitive code;
   - add `use` of a sensitive code.
2. **No other path.** A single-admin company gains a second admin-equivalent user only through the platform request-and-fulfil bootstrap. That process is limited to the default `org_admin` role, and is never reusable for later grants or edits.
3. **Role-change approval.** The approver must not hold the edited role.
4. **Invitations and approvals.**
   - Tokens never reach any API caller; they go only to the encrypted mailer outbox.
   - Re-issuing an invitation goes to the same person, and never moves or extends an approval.
   - Each approval is bound to the target, the permission set, the branch scope and the role version, and is checked again at acceptance.
5. **Repeatable bootstrap.** A company may use the bootstrap again whenever it has exactly one active admin-equivalent user and no active request. There is no frequency or lifetime limit. Each cycle is independent, and records from earlier cycles cannot be reused.


## Amendment 4 (Prompt 06, 2026-12-07): account recovery approval and the canonical admin-equivalent definition

1. **Canonical definition, replacing all earlier wording.** A user is organization-admin-equivalent only when they effectively hold all three of:
   - `use` of `users.manage`, with all-branch scope;
   - `use` of `access.roles.assign`, with all-branch scope;
   - `may_assign` for every current tenant permission.

   Branch-limited holders are not admin-equivalent. They cannot approve, do not count toward last-admin protection, and cannot take part in the bootstrap. Gaining all-branch scope for either code needs approval. Effective state is computed as (code, kind, branch scope) across all grants, including approved grants awaiting acceptance. Widening a sensitive code's branch scope is a gain that needs approval.
2. **Account recovery approval.** When the target is admin-equivalent, or holds any sensitive `use` or `may_assign` right, these actions need approval by a different active admin-equivalent user who is neither the actor nor the target:
   - reactivation;
   - email change;
   - authenticator reset;
   - Google unlinking.

   Each approval is bound to the target's exact rights and state, checked again, and executed atomically. Disabling, revoking sessions, devices or roles, and removing rights stay immediate and audited. A sole admin uses the second-admin bootstrap and cannot recover another admin's account alone.


## Amendment 5 (Prompt 06, 2026-12-07): recovery-actor separation

- The person who performed the most recent recovery action on a user may neither request nor approve a gated change for that user. Recovery actions are reactivation, email change, authenticator reset and Google unlinking. Gated changes are those that add sensitive `use`, add sensitive `may_assign`, or make the user admin-equivalent.
- The restriction ends only in one of two ways:
  - a different person performs a later recovery action;
  - the user completes a fresh self-service sign-in with two-step, using a password or Google link and an authenticator that were all set before the recovery.

  Sessions, refreshes, trusted devices, recovery codes and invitation acceptance do not end it. There is no time limit, and requests or their outcomes never end it.
- The approver is shown the target's recovery history.
- Enforced in PostgreSQL at request, approval and activation, under the company lock. Detail is in TENANT_CONTEXT_DESIGN.md section 11.17.


## Amendment 6 (Prompt 06, 2026-12-07): cumulative recovery-actor restrictions

This replaces the end conditions in Amendment 5.

- Every actor who performs a recovery action is added to the target's restricted set. A later recovery by someone else adds that person, and never moves or removes an earlier restriction.
- A restricted actor may not request or approve, for that target:
  - gated changes, including through bulk changes, role edits and invitations;
  - recovery actions;
  - protection clearance.
- Restrictions are cleared, all together, only by a fresh self-service sign-in. It must use a password or Google link, and a TOTP factor, whose credential versions both predate the first restriction. The versions are proved by a `cv` claim in the signed assertions, and checked atomically in PostgreSQL.
- Sessions, refreshes, trusted devices, recovery codes, invitation acceptance, password resets and administrator-assisted resets never clear restrictions. If the target no longer holds such credentials, the restrictions remain. There is no expiry, transfer or override. Any future recovery process for that case needs a separate owner decision.
- Detail is in TENANT_CONTEXT_DESIGN.md section 11.17.


## Amendment 7 (Prompt 06, 2026-12-07): email ownership is part of clearance

This replaces the clearance condition in Amendment 6.

- Recovery restrictions clear only after both of these succeed:
  - a qualifying fresh sign-in, as in Amendment 6;
  - fresh proof of email ownership, in that same session.
- **If no recovery changed the email,** the user confirms the current address through a single-use, expiring token sent by the mailer.
- **If a recovery changed it,** confirming that address is refused. The user must replace it through a self-service email change, verified at the new address through the encrypted outbox. An administrator-assisted email change never counts.
- **Clearance is atomic.** It checks that no new restriction or credential change happened since the sign-in, records both events, and invalidates other outstanding tokens.
- **Password resets.** While restrictions are active and the email was set by a recovery, password-reset requests send nothing. This stops the recoverer from resetting the password to block clearance.


## Amendment 8 (Prompt 06, 2026-12-07): restricted actors cannot block clearance

- While a user has active recovery restrictions, every actor in that user's restricted set is barred from three actions on that user:
  - disabling them;
  - revoking their sessions;
  - revoking their trusted devices.
- The bar applies through every path: direct calls, bulk operations, other functions, API paths and background jobs.
- Refusals are audited and notified, without tokens or credentials.
- Admins outside the restricted set keep these actions, immediately and without approval.
- The bar is specific to that user. It ends only when clearance succeeds (Amendment 7). The final clearance step also needs a fresh re-authentication with pre-restriction credentials, so a stolen session cannot complete it.


## Amendment 9 (Prompt 06, 2026-12-07): containment and suspension during recovery

1. **Containment.** A restricted actor may request to disable the target, revoke their sessions or revoke their devices.
   - The request runs only after approval by a different active, all-branch admin-equivalent user who is neither the requester nor the target, and is not restricted for the target.
   - Approval is bound to the exact actions and target state, and is executed atomically.
   - It never runs while the target has a pending clearance attempt.
   - Role revocation stays immediate.
   - With no eligible approver, the restricted actor can revoke roles, use the second-admin bootstrap, or file a company suspension request for platform review (Amendment 10). There is no self-approval or bypass.
2. **Suspension.** Suspending a company invalidates every pending clearance attempt and its tokens in the same transaction, and audits it.
   - Restrictions are preserved.
   - Reactivation restores nothing, and users restart clearance from Step A.
   - Evidence from invalidated attempts is never reused.
   - Every clearance step checks that the company is active.


## Amendment 10 (Prompt 06, 2026-12-07): company suspension requests

Suspension requests are an exceptional containment path, not a general facility.

1. **Who may file.** Only an active, all-branch admin-equivalent user who is restricted for a named target user and has no eligible second approver. There is one open request per company.
2. **What a request contains.** Only the reason codes `hostile_or_compromised_account` or `other`; no free text.
3. **What the platform sees.** The target reference stays in the tenant audit. Platform admins see only the company, the reason code, the time and the status.
4. **Lifecycle.** The statuses are `open`, `actioned` (company suspended through the approved suspension behaviour), `dismissed` and `cancelled`. The database enforces the transitions.
5. **Notifications.** Every admin-equivalent user except the target is notified when a request is filed. The target can neither see nor cancel the request. Before actioning, the platform function re-checks eligibility; a request that no longer qualifies is dismissed as `no_longer_eligible`.
6. **Limits.** No numeric limit beyond the D7 API limits.


## Amendment 11 (Prompt 06, 2026-12-07): second-admin bootstrap during suspension

- A second-admin request filed before a suspension may be fulfilled by a verified platform admin while the company is suspended. The section 11.11 rules apply exactly, and eligibility is re-checked at fulfilment and again at acceptance.
- During suspension, no new bootstrap request can be created, and invitations cannot be accepted.
- The token stays in the encrypted outbox. The bootstrap clears no recovery restriction and removes no audit history.
- After reactivation and acceptance, the new admin disables the hostile user through the normal tenant process.
- The platform/tenant boundary is unchanged: the platform never disables or modifies tenant users.
- The request's expiry keeps running during a suspension. Fulfilment during a suspension is allowed only for a request filed before it.
- Second-admin eligibility is not extended. When several legitimate admins are all restricted for a hostile user, they add a new admin through an approved `org_admin` invitation. When the hostile user is admin-equivalent and only one legitimate admin remains, that admin revokes the hostile user's roles first and then uses the bootstrap.
