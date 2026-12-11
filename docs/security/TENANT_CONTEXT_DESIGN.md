# Tenant context binding and credential protection in PostgreSQL (DB-10)

- **Status:** Design v16, **FROZEN** (2026-12-07, owner instruction to close the Prompt 06 design review after the final round; the final-round fixes are in place). Previously a frozen candidate for owner decisions D1, D2 and the role-delegation decisions of 2026-12-06 and 2026-12-07 (Prompt 06). v5 to v15 are described in section 16. v16 applies the v15 review fixes and the owner's decision on the bootstrap during suspension. After one final review round the design is frozen (owner instruction, 2026-12-07). **Implementation waits for the owner's explicit authorization.**
- **Owner decisions recorded after the freeze (2026-12-07, documentation only; v16 remains the frozen version):** the approved values for `second_admin_request_seconds`, `second_admin_invitation_seconds` and the D22 platform keys (section 10), and the lifecycle of an expired second-admin invitation (11.11, "Expired invitation and the pending account"). Every other D21 value and every D7 value stays pending.
- **Gate 1 corrections (owner decisions, 2026-12-07; recorded in v16, no v17):** two narrow corrections of the frozen design, approved after the Gate 1 reviews of migration 00008: G1-1 (employee records) and G1-6 (audit metadata), together with the recovery-code format; then the final corrections G1R-F1 (employee edits and position changes), G1R-F5 (reserved audit event names, and the meaning of `occurred_at`) and G1R-F6 (inactive branches); and the final branch correction: R3-F1 (branch changes), edit scope by the effective position, and the exact audit name allowlist; and the Gate 1 F2 and F3 decisions: unauthenticated authentication events and controlled branch creation. They are described in section 11.19. Where 11.19 differs from an earlier section, 11.19 applies.
- **History:**
  - v1: rejected by Codex.
  - v2 (signed sign-in assertion, owner decision) and v3: approved with changes by Codex and by an independent database and security review. Neither found a fundamental flaw.
  - v4: on 2026-12-06 the owner chose to close the within-company credential finding in Prompt 06 as well. v4 adds that, the v3 review changes, and the exact function list.
  - Implementation: test-first, by migration `00008_tenant_binding.sql`, after the final v4 review (section 16).
- **Decisions:** ADR-003, ADR-008, D1, D2 (BR-PLAT-002 initial policy), D4, D5, D6, D10, D18, D19
- **Out of scope (Prompt 07):** Go handlers, the HTTP identity module, the mailer, and the operation for editing role permissions. This migration provides only their database layer.

## 1. Problem

Row-level security compared each row's `tenant_id` with `current_setting('app.tenant_id')`. Any role can change that setting. `set_config()` can do it inside a single `SELECT`, so one injected statement or code defect running as `acube_app` could select another company.

Reviews of the fix found two more problems.

- **Within one company, `acube_app` could rewrite other users' credential rows.** It could point a session at an administrator, mark it two-step verified, replace a password hash or plant a reset token.
- **Platform code could manufacture its own two-step-verified platform session.**

## 2. Guarantees and limits

| #   | Guarantee                                                                                                                                                                                                                                                            |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1  | Only owner-controlled functions decide a transaction's company and user. Each checks a credential the database can verify itself: a raw token that it hashes, or an HMAC assertion whose key no runtime role can read                                              |
| G2  | No runtime role can write, replace or forge that decision                                                                                                                                                                                                            |
| G3  | A transaction is bound at most once. After binding, or after any write, it cannot be bound again, including after `ROLLBACK TO SAVEPOINT` or a caught exception                                                                                                       |
| G4  | Commit, rollback, failure, connection reuse and database restore all leave the next transaction unbound                                                                                                                                                              |
| G5  | Without a binding, tenant tables are empty and tenant writes are refused                                                                                                                                                                                             |
| G6  | **No runtime role writes a credential or authorization row directly.** Protected: sessions, passwords, authenticators, recovery codes, trusted devices, invitations, reset tokens, Google links, sign-in accounts' email and status, role grants, and every platform table. They change only through the named functions in section 11 |
| G7  | Two-step state (`mfa_verified_at`, confirmed authenticators) changes only after a verification the database checks: a two-step assertion, a recovery code checked in the database, or a trusted-device token                                                       |
| G8  | Functions that act on another user check the caller's permission code inside PostgreSQL, from the bound user's role grants. They never accept a user, company or permission claim supplied by the caller as authority                                                |
| G9  | `acube_auth` holds no privilege on any tenant table. `acube_platform` holds no privilege on any table                                                                                                                                                                |
| G10 | No security value is invented. Lifetimes and limits the owner has not approved come from `app.security_parameters`, which ships empty. A function that needs a missing value refuses to run                                                                         |

Limits:

- **R-DB10-1, full compromise of the API.** Remote code execution in the API, or theft of its memory or secrets, yields the assertion key and live cookies. The signed assertion does not remove this risk.
- **R-DB10-2, ordinary data within a company.** SQL injection running as `acube_app` can read and change the bound company's business data with all of `acube_app`'s privileges: employees, projects, approvals, and settings within their constraints. The Go policy functions keep permissions for business data (ADR-008). G6 to G8 cover only the means of escalation: credentials, sign-in accounts and role grants.
- **R-DB10-3, password hashes.** `find_sign_in_account` returns the Argon2id hash so that Go can verify it. SQL running as `acube_auth` can read any account's hash by identifier (D19, accepted provisionally).
- **R-DB10-4, lockout abuse.** SQL running as `acube_auth` can increment failure counters, and so lock accounts out. That is denial of service, not access.
- **R-DB10-5, actions on one's own account.** SQL injection in a user's own request can do what that user may do to their own account, such as signing out, forgetting a device or starting enrolment. It cannot mark two-step as done (G7).

## 3. Roles

| Role             | Used by                                                                       | Database access                                                                                                                     |
| ---------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `acube_owner`    | Migrations and key installation. Owns every object. Never a runtime credential | Owner                                                                                                                               |
| `acube_app`      | Every request carrying a tenant session cookie                                | `app.bind_session(token)`. Business tables through row-level security. Credential and grant tables: read-only (section 8), changed only through section 11.1 |
| `acube_auth`     | **New.** Handlers for identity steps before a session exists, through a separate small pool | Section 11.2 functions, plus `oidc_sign_in_flows`, which holds no tenant data                                                       |
| `acube_platform` | Platform administration                                                       | Section 11.3 functions only. No table privilege                                                                                     |

**All four roles:**

- are `NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB`;
- are members of no role;
- own nothing.

**Bootstrap files:**

- `db/bootstrap/roles.sql` creates `acube_auth` and fails closed as it does today.
- A new `db/bootstrap/database.sql` revokes `CREATE` on schema `public` and `TEMPORARY` on the database from `PUBLIC`. The administrator runs it after `CREATE DATABASE`.

**Default privileges (finding F-02).** Migration 00001 ran `ALTER DEFAULT PRIVILEGES IN SCHEMA app REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC`. Per-schema defaults can only add to the global defaults, so it had no effect. Today `PUBLIC` can execute every function in `app`, as confirmed on the test database.

00008 makes these changes:

- runs the global `ALTER DEFAULT PRIVILEGES FOR ROLE acube_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC`;
- removes the per-schema function and table grants to runtime roles;
- revokes `PUBLIC` execute from every existing function;
- grants explicitly.

A test then creates a new function and table, and asserts that neither `PUBLIC` nor any runtime role received a privilege.

## 4. Where the authoritative context is stored

```
app.tenant_bindings        logged table owned by acube_owner; no privilege for any runtime role;
                           excluded from logical dumps (pg_dump --exclude-table-data);
                           truncated by the restore runbook; fillfactor 50 so updates stay heap-only (HOT)
  backend_pid        integer      PRIMARY KEY     pg_backend_pid()
  postmaster_start   timestamptz  NOT NULL        pg_postmaster_start_time()
  xact_id            xid8         NOT NULL        top-level transaction ID that made the binding
  tenant_id          uuid         NOT NULL
  user_id            uuid         NOT NULL
  session_id         uuid         NOT NULL
  bound_at           timestamptz  NOT NULL
```

A binding is valid only while all three values match the current connection:

- `backend_pid = pg_backend_pid()`;
- `postmaster_start = pg_postmaster_start_time()`;
- `xact_id = pg_current_xact_id_if_assigned()`.

Why a stale row can never match:

- **Within one server run,** `xid8` transaction IDs are never reused. A row left by an earlier transaction, by a rolled-back update, or by an exited process whose ID is reused, therefore never matches.
- **After a restart, or a physical or logical restore,** the postmaster start time differs, so restored rows never match. This holds even if a new cluster's transaction counter and a reused process ID line up with an old row. Excluding the table from dumps and truncating it on restore is a second safeguard.
- **The table is logged, not unlogged.** Unlogged tables behave differently on Aurora, during Cloud SQL failover and on replicas. A logged table behaves the same everywhere.

## 5. Reading the context

`app.current_tenant_id()`, `app.current_user_id()` and `app.current_binding()` are `SECURITY DEFINER`, `STABLE` and `PARALLEL RESTRICTED`. They read only the caller's own valid row.

- **Tenant policies** apply to `acube_app` only, with both clauses: `USING (tenant_id = (SELECT app.current_tenant_id())) WITH CHECK (same)`.
  - The scalar subquery runs once per statement, as an InitPlan.
  - `PARALLEL RESTRICTED` keeps it in the leader process, where `pg_backend_pid()` is the connection's own.
- **`tenants.tenant_self`** becomes `id = (SELECT app.current_tenant_id())`.
- **Credential tables `acube_app` may read** are further limited to the bound user's own rows, by a restrictive `SELECT` policy: `user_id = (SELECT app.current_user_id())`.
  - PostgreSQL combines restrictive policies with `AND`, so they narrow the permissive tenant policy and can never widen it.
  - `acube_app` has no write privilege on these tables, so no policy needs to police writes.
- **The setting `app.tenant_id` is no longer read.** A test proves that setting it changes nothing.

## 6. Rules for every owner-privileged function

1. `SECURITY DEFINER`, owned by `acube_owner`, with `SET search_path = pg_catalog, pg_temp`.
   - Every table and every non-catalog function is schema-qualified, for example `public.sessions` and `ext.hmac`.
   - PostgreSQL never resolves functions or operators through `pg_temp`, and listing it last stops temporary tables from shadowing real ones (finding F-01, reproduced on PostgreSQL 19).
2. `EXECUTE` is revoked from `PUBLIC` and granted to exactly the roles in section 11. A catalog test compares every function in `app` with that list. It checks name, argument types, owner, security mode, `search_path` and grantees.
3. **Bind guard.** The first executable statement of every bind function is the start-of-transaction guard. If `pg_current_xact_id_if_assigned()` is not null, it raises SQLSTATE `ACB01`.
4. **Tokens.**
   - New tokens are generated inside the database with `ext.gen_random_bytes(32)`. This covers sessions, challenges, trusted devices, invitations and recovery codes.
   - They are returned to the caller once, and stored only as `sha256` hashes.
   - Raw tokens presented later are hashed inside the database. A stored hash is never accepted as a credential.
   - The lookups that accepted hashes (`find_session`, `find_invitation`, `find_password_reset`) are dropped.
5. Inputs are validated (formats, lengths, enumerations) before anything happens. A function refuses to run if a security parameter it needs is not configured (G10).
6. Failures return no rows or `false`, and write nothing that could help an attacker. Error messages never contain credentials.

## 7. `acube_app`: binding a session

`app.bind_session(p_token text)`:

1. Start-of-transaction guard.
2. Find the session by hash: not revoked, idle and absolute expiry in the future, user `active`, tenant `active`.
3. No session found: return no rows.
4. Session found: upsert the binding row, and return the tenant, user, session ID, `mfa_verified_at`, `keep_signed_in` and expiries.

**Request lifecycle (Prompt 07):**

1. `BEGIN` (read-write).
2. `SELECT * FROM app.bind_session($1)` as the first statement, with the raw cookie as a bound parameter.
3. The handler's sqlc queries, which keep their `tenant_id = @tenant_id` filters.
4. `ROLLBACK` for requests that changed nothing, which skips the commit flush. Otherwise `COMMIT`.

The data-access layer offers no other way to obtain a tenant connection.

## 8. Table privileges after 00008

`acube_app` keeps its current privileges on business tables: employees, organization, projects, approvals, notifications, files, settings, and audit insert. **Corrected at Gate 1 (11.19):** `acube_app` has no `INSERT` or `DELETE` on `employees` and no write on `employee_id_sequences` (G1-1), and it may insert only the payload columns of `audit_events` (G1-6). After the final corrections it has no direct write on `employees` or `employee_positions` at all: edits and position changes go through `app_update_employee` and `app_change_employee_position` (G1R-F1). It cannot write audit events under names reserved for the database (G1R-F5), and it may write only the contract's application event names (final branch correction). It cannot insert, update, delete or truncate `branches`; branch creation and changes go through `app_create_branch` (Gate 1 F3) and `app_update_branch` (R3-F1). For credential and grant tables:

| Table                                                                                                                                                         | `acube_app`                                                                                                   | `acube_auth`             | `acube_platform` |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------ | ---------------- |
| `sessions` (without `token_hash`), `trusted_devices` (without `token_hash`), `external_identities`, `mfa_totp_factors` (without `secret_ciphertext`), `mfa_recovery_codes` (without `code_hash`) | `SELECT` on non-secret columns, own rows only                                                                  | none                     | none             |
| `password_credentials`, `password_reset_tokens`, `two_step_challenges`                                                                                        | none                                                                                                          | none                     | none             |
| `invitations` (without `token_hash`)                                                                                                                          | `SELECT`                                                                                                      | none                     | none             |
| `users`                                                                                                                                                       | `SELECT`; `UPDATE (display_name)` only                                                                        | none                     | none             |
| `roles`, `role_permissions`, `user_roles`, `user_role_branches`                                                                                               | `SELECT`                                                                                                      | none                     | none             |
| `audit_events`                                                                                                                                                | `SELECT`; `INSERT` with a restrictive check `actor_user_id IS NULL OR actor_user_id = (SELECT app.current_user_id())` | none                     | none             |
| `oidc_sign_in_flows`                                                                                                                                          | none                                                                                                          | `SELECT, INSERT, DELETE` | none             |
| `tenants`                                                                                                                                                     | `SELECT`, own row                                                                                             | none                     | none             |
| `platform_*`                                                                                                                                                  | none                                                                                                          | none                     | none             |
| `app.tenant_bindings`, `app.assertion_keys`, `app.consumed_assertions`, `app.security_parameters`, `app.permission_codes`                                     | none                                                                                                          | none                     | none             |

Every write to these tables goes through section 11.

## 9. Signed assertions

### 9.1 Who may sign

Go issues assertions from one signer inside the identity package: `Sign(principal)`.

- The principal type has no exported constructor. Only these produce it:
  - the password verifier, after Argon2id succeeded and the lockout allowed the attempt;
  - the Google verifier, after the signature, issuer, audience, expiry, nonce and verified-email checks;
  - the TOTP verifier, after a correct code for the stated challenge, session or pending secret.
- The signer takes no user, company or permission from its callers.
- Prompt 07 adds a Go test and a static analyser that fail if anything outside the identity package constructs a principal or calls the signer.

### 9.2 Claims

| Claim     | Content                                                                                       |
| --------- | --------------------------------------------------------------------------------------------- |
| `v`       | `1`                                                                                           |
| `kid`     | Key version                                                                                   |
| `aid`     | 128 random bits from `crypto/rand`, as a UUID. Usable once                                    |
| `sub`     | The authenticated user's ID: `users.id`, or `platform_users.id` for `platform_*` purposes     |
| `amr`     | `password`, `google` or `totp`                                                                |
| `aud`     | `acube-db`                                                                                    |
| `cv` | Credential version: the `set_epoch`, `linked_epoch` or `confirmed_epoch` of the credential that was verified (11.17), as base-10 digits, or `-` for purposes that do not need it. Required for `sign_in`, `two_step` and `reauth` |
| `purpose` | One of the purposes below                                                                     |
| `ctx`     | What the assertion is tied to (below)                                                         |
| `iat`     | Issued at, Unix seconds                                                                       |
| `exp`     | Expiry, Unix seconds. The database refuses any assertion where `exp - iat` exceeds `assertion_max_seconds` |

| Purpose               | Allowed `amr`        | `ctx`                                                                                                  | Accepted by                                        |
| --------------------- | -------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------- |
| `sign_in`             | `password`, `google` | `-`                                                                                                    | `auth_sign_in`                                     |
| `two_step`            | `totp`               | Challenge ID                                                                                           | `auth_complete_two_step`                           |
| `link_google`         | `google`             | `hex(sha256(len(issuer) ":" issuer len(subject) ":" subject))`. Length-prefixed, so unambiguous        | `auth_accept_invitation_google`, `app_link_google` |
| `totp_enrol`          | `totp`               | `hex(sha256(secret_ciphertext))` of the pending authenticator                                          | `app_confirm_totp_enrolment`                       |
| `platform_sign_in`    | `password`           | `-`                                                                                                    | `platform_sign_in`                                 |
| `platform_two_step`   | `totp`               | Platform session ID                                                                                    | `platform_complete_two_step`                       |
| `platform_totp_enrol` | `totp`               | `hex(sha256(secret_ciphertext))` of the pending platform authenticator                                 | `platform_confirm_totp_enrolment`                  |
| `reauth`              | `password`, `totp`   | Bound session ID                                                                                       | `app_change_password`, `app_remove_totp`, `app_confirm_email`, `app_confirm_email_change`. For the last two, also the qualifying-session and pre-baseline `cv` checks in 11.17 |

For TOTP-based purposes (`two_step`, `totp_enrol`, `platform_two_step`, `platform_totp_enrol`, and `reauth` with `amr` `totp`), `ctx` is `<context>:<step>`, where `<step>` is the TOTP time step that was accepted, in base 10 (section 11.6). For `reauth`, `<context>` is the bound session ID: `<session id>` when `amr` is `password`, and `<session id>:<step>` when `amr` is `totp`. The function parses `ctx` with an exact pattern for its purpose and `amr`, and refuses anything else.

An assertion is issued only after a successful authentication of the kind named in `amr` (owner condition 1).

**MAC.** `HMAC-SHA-256(key[kid], "acube-assertion|v1|kid|aid|sub|amr|cv|acube-db|purpose|ctx|iat|exp")`:

- UTF-8 text;
- UUIDs in lowercase hyphenated form, integers in base 10;
- every field has a closed format that cannot contain `|`.

The Go and SQL tests share one test vector.

### 9.3 Verification

`app.verify_assertion(...)` is an internal helper with no runtime grant. Every function that accepts an assertion calls it. It runs these steps in order:

1. **Shape:**
   - `aud` is `acube-db`;
   - the purpose and `amr` are an allowed pair;
   - `exp > iat`, and the lifetime is within `assertion_max_seconds`;
   - `iat <= now() + 5 seconds`, and `exp > now()`.
2. **Context:** the calling function's expected purpose, `sub` and `ctx` match exactly.
3. **Key:** the key is found with `status IN ('active', 'verify_only')`.
4. **MAC:**
   - recompute it with `ext.hmac`;
   - compare through blinding: `sha256(r || computed) = sha256(r || given)`, with a fresh random `r`. PostgreSQL has no documented constant-time comparison; blinding stops an attacker from steering which bytes are compared.
5. **Consumption:** insert `aid` into `app.consumed_assertions`.
   - The primary key makes a replay fail.
   - A concurrent replay waits for the first transaction, then fails.

All of this, and the accepting function's own work, is one transaction. A rollback also rolls back the consumption. That assertion never left the API process, and the signer never reuses one.

### 9.4 Keys

**Storage.** `app.assertion_keys (kid, secret bytea CHECK (length(secret) >= 32), status, created_at, retired_at)`:

- at most one `active` key;
- no privilege for any runtime role.

**Installation.** An operator, as `acube_owner`, runs `app.install_assertion_key(kid, secret)` with the secret sent as a bound parameter (psql `\bind`, or a tool that uses the extended protocol). It is never interpolated into SQL text, so it appears neither in `pg_stat_activity` nor in error logs.

**Rotation:**

1. Install the new key. The old key becomes `verify_only` in the same call.
2. Deploy the API with the new `kid`.
3. Retire the old key once at least `assertion_max_seconds` have passed.

**Suspected leak:** retire the key at once, and revoke sessions created since the suspected leak.

**Environments.** Development uses a documented development-only key. Tests use a synthetic key.

**Who else can read the key:** the host operator and anyone holding a backup. Both already hold all the data.

## 10. Security parameters (G10)

`app.security_parameters (key text PRIMARY KEY, value integer CHECK (value > 0), approved_on date NOT NULL, approval text NOT NULL)`. Owner-only. It ships empty. Keys used by 00008:

| Key                                                                                                                                                                                                  | Used for                                       | Status                                                                     |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------- |
| `assertion_max_seconds`                                                                                                                                                                              | Longest assertion lifetime                     | 60 proposed; owner decision D21                                            |
| `two_step_challenge_seconds`                                                                                                                                                                         | Lifetime of the two-step challenge cookie      | Not decided (D21)                                                          |
| `password_reset_seconds` (Prompt 07)  | Reset token lifetime | Not decided (D21) |
| `first_admin_reissue_min_seconds` | Minimum time between first-admin re-issues | Not decided (D21) |
| `second_admin_request_seconds` | Time allowed for platform fulfilment of a second-admin request. It applies only until fulfilment and keeps running during a suspension; after fulfilment the invitation's expiry governs (11.12 G) | **Approved: 604,800 (168 elapsed hours)**, owner, 2026-12-07 (D21) |
| `second_admin_invitation_seconds` | Lifetime of the second admin's invitation, from fulfilment. Separate from `second_admin_request_seconds` and from `invitation_max_seconds`; keeps running during a suspension (11.11) | **Approved: 259,200 (72 elapsed hours)**, owner, 2026-12-07 (D21) |
| `email_verification_seconds` | Lifetime of an email confirmation or change token | Not decided (D21) |
| `invitation_max_seconds`                                                                                                                                                                             | Longest invitation lifetime an admin may set   | Not decided (D21)                                                          |
| `platform_lockout_threshold`, `platform_lockout_window_minutes`, `platform_lockout_minutes`, `platform_otp_max_attempts`, `platform_otp_lock_minutes`, `platform_idle_minutes`, `platform_absolute_hours` | Sign-in and session limits for platform admins | **Approved**, owner, 2026-12-07 (D22): `platform_lockout_threshold` 5, `platform_lockout_window_minutes` 15, `platform_lockout_minutes` 15, `platform_otp_max_attempts` 3, `platform_otp_lock_minutes` 15, `platform_idle_minutes` 30, `platform_absolute_hours` 12 |

Approved values are still not shipped by the migration: the table ships empty (G10), and an owner-run step inserts each approved value with its `approved_on` date and approval reference after implementation. Keys marked "Not decided" stay absent, and functions that need them refuse to run.

Tenant sign-in and session values come from `organization_settings` (BR-SEC-001, approved). Under D6, organizations may only make them stricter:

| Setting                           | Allowed range                       |
| --------------------------------- | ----------------------------------- |
| `lockout_threshold`               | 1 to 5                              |
| `lockout_window_minutes`          | at least 15                         |
| `lockout_duration_minutes`        | at least 15                         |
| `otp_max_attempts`                | 1 to 3                              |
| `otp_lock_minutes`                | at least 15                         |
| `idle_timeout_privileged_minutes` | 1 to 30                             |
| `idle_timeout_minutes`            | 1 to 480                            |
| `absolute_session_hours`          | 1 to 12                             |
| `keep_signed_in_days`             | 0 to 30                             |
| `trusted_device_days`             | 0 to 30                             |
| `password_min_length`             | 12 to 128 (unchanged)               |

Tests insert synthetic parameter values and remove them afterwards.

## 11. Function catalogue

Every function here:

- is `SECURITY DEFINER` and owned by `acube_owner`;
- follows section 6;
- is granted to exactly one role.

Two kinds of authorization:

- **Self:** the function acts only on the bound user.
- **Permission code:** the function checks the code with `app.current_user_has_permission(code)`, which reads the bound user's `user_roles` and `role_permissions`.

### 11.1 `acube_app` (bound by `bind_session`)

| Function                                                                                                                              | Authorization                                                       | Effect and rules                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bind_session(token text)`                                                                                                            | Raw session token                                                   | Section 7                                                                                                                                                                                                                                         |
| `current_tenant_id()`, `current_user_id()`, `current_binding()`                                                                       | Binding                                                             | Read the caller's own binding                                                                                                                                                                                                                     |
| `current_user_has_permission(code text)`                                                                                              | Binding                                                             | Whether the bound user holds `code` as a `use` right through any role. The code must match the permission format                                                                                                                                 |
| `app_touch_session()`                                                                                                                 | Self                                                                | Extends the bound session's idle expiry using `organization_settings`, never past the absolute expiry. The API calls it only when the expiry is older than half the idle window, and then commits                                               |
| `app_sign_out()`                                                                                                                      | Self                                                                | Revokes the bound session                                                                                                                                                                                                                         |
| `app_revoke_my_session(session_id uuid)`                                                                                              | Self                                                                | Revokes another session of the bound user                                                                                                                                                                                                         |
| `app_rotate_session() returns text`                                                                                                   | Self                                                                | Revokes the bound session, then creates a new one for the same user with the same two-step state and absolute expiry. Returns the new raw token                                                                                                  |
| `app_change_password(new_hash text) returns text`                                                                                     | Self (Go has verified the current password)                         | Sets the bound user's Argon2id hash after checking its format. The D10 trigger revokes every session and trusted device. The function then creates a replacement session with the old session's two-step state and returns its token          |
| `app_start_totp_enrolment(secret_ciphertext bytea)`                                                                                   | Self                                                                | Stores an unconfirmed authenticator. Refuses if one is already confirmed                                                                                                                                                                         |
| `app_confirm_totp_enrolment(assertion…) returns text[]`                                                                               | Self **and** a `totp_enrol` assertion for the pending secret        | Confirms the authenticator, replaces the recovery codes with new ones generated in the database (returned once), and marks the bound session two-step verified                                                                                  |
| `app_remove_totp()`                                                                                                                   | Self; bound session two-step verified within the idle window        | Removes the authenticator and recovery codes                                                                                                                                                                                                      |
| `app_regenerate_recovery_codes() returns text[]`                                                                                      | Self; bound session two-step verified                               | Replaces the recovery codes                                                                                                                                                                                                                       |
| `app_forget_trusted_device(device_id uuid)`                                                                                           | Self                                                                | Revokes one of the bound user's trusted devices                                                                                                                                                                                                   |
| `app_link_google(issuer, subject, assertion…)`                                                                                        | Self **and** a `link_google` assertion for that issuer and subject  | Links the Google identity to the bound user                                                                                                                                                                                                       |
| `admin_revoke_user_sessions(user_id uuid) returns integer`                                                                            | `users.manage`                                                      | Revokes every session of a user in the bound company                                                                                                                                                                                             |
| `admin_set_user_status(user_id uuid, status text)` | `users.manage`; dominance; not self | `active` to `disabled` and back only. Disabling is immediate, and revokes sessions and trusted devices. Reactivating a protected target goes through the approval workflow in 11.13. Cannot change users in status `invited`                                                                                                                    |
| `admin_issue_invitation(user_id uuid, email text, display_name text, expires_at timestamptz) returns uuid` (v7: returns only the invitation ID; the token goes to the outbox, 11.12 C) | `employees.invitations.create`                                      | If `user_id` is null, creates the sign-in account in status `invited`. Otherwise the target must be `invited`, so an active account can never be re-invited to replace its password. Revokes earlier open invitations. `expires_at` must be within `invitation_max_seconds` |
| `admin_grant_user_role(user_id uuid, role_id uuid, all_branches boolean, branch_ids uuid[]) returns uuid`                             | `access.roles.assign`                                               | Grants a role within the bound company                                                                                                                                                                                                            |
| `admin_revoke_user_role(user_role_id uuid)`                                                                                           | `access.roles.assign`                                               | Removes a grant                                                                                                                                                                                                                                   |
| `admin_approve_role_grant(request_id uuid, role_version bigint)`, `admin_reject_role_grant(request_id uuid, reason text)`, `admin_cancel_role_grant(request_id uuid)` | Admin-equivalent, not the requester or the target (approve, reject); the requester (cancel) | Section 11.7 |
| `admin_request_role_change(role_id uuid, proposed jsonb)`, `admin_approve_role_change(request_id uuid, base_permission_version bigint)`, `admin_reject_role_change(request_id uuid, reason text)`, `admin_cancel_role_change(request_id uuid)` | Section 11.12 B | Role edits |
| `admin_request_account_action(target_user_id uuid, action text, change jsonb)`, `admin_approve_account_action(request_id uuid, target_rights_digest bytea)`, `admin_reject_account_action(request_id uuid, reason text)`, `admin_cancel_account_action(request_id uuid)` | Section 11.13 | Account recovery and restoration |
| `app_request_email_confirmation()`, `app_confirm_email(token text, reauth assertion…)`, `app_request_email_change(new_email text)`, `app_confirm_email_change(token text, reauth assertion…)` | Self; only in the qualifying session of a pending clearance attempt; the final step needs a `reauth` assertion with pre-baseline `cv` | Step B of clearance (11.17). No self-service email change outside clearance. Tokens go only to the outbox |
| `admin_request_company_suspension(target_user_id uuid, reason_code text)`, `admin_cancel_company_suspension_request(request_id uuid)`, `app_cancel_clearance_attempt()` | Restricted all-branch admin-equivalent user with no eligible approver (filing); the requester, or another all-branch admin-equivalent member of the target's restricted set, never the target (cancel a request); self (cancel an attempt) | 11.17 |
| `admin_request_second_admin(email text, display_name text)`, `admin_cancel_second_admin_request()` | Sole active admin-equivalent user | Section 11.11 |
| `next_employee_code()` | Owner only after G1-1 (11.19) | Runs only inside `app_create_employee`; no runtime grant. Search path pinned to `pg_catalog, pg_temp` |

Role permissions are edited only through `admin_request_role_change` and `admin_approve_role_change` (11.12 B). Prompt 07 adds the contract operation and handler on top of them. They validate codes against `app.permission_codes` and edit existing roles only (D18).

Every admin function constrains every target lookup and change to `(SELECT app.current_tenant_id())`. An absent target and a target in another company fail identically (SQLSTATE `ACB04`, no detail). `admin_issue_invitation` returns the same generic error whether an email is taken in this company or in another, so it cannot be used to discover other companies' accounts.

### 11.2 `acube_auth` (never bound)

| Function                                                                                                         | Credential                                                                                     | Effect                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `find_sign_in_account(identifier text)` (v12: also returns `set_epoch`)                                                                          | None (lookup)                                                                                  | User ID, status, Argon2id hash, lockout state                                                                                                                                                                                                                                                                                             |
| `find_external_identity(issuer text, subject text)` (v12: also returns `linked_epoch`)                                                              | None (lookup)                                                                                  | The linked user ID only                                                                                                                                                                                                                                                                                                                   |
| `auth_record_sign_in_failure(user_id uuid)`                                                                      | None                                                                                           | Increments the counter and applies the organization's lockout. Cannot reset anything                                                                                                                                                                                                                                                      |
| `auth_sign_in(assertion…, keep_signed_in boolean, trusted_device_token text, ip inet, user_agent text)`           | `sign_in` assertion                                                                            | See the rules below this table                                                                                                                                                                                                                                                                                                            |
| `auth_two_step_context(challenge_token text)`                                                                    | Raw challenge token                                                                            | Challenge ID, encrypted TOTP secret, lock state. Read only                                                                                                                                                                                                                                                                                |
| `auth_record_two_step_failure(challenge_token text)`                                                             | Raw challenge token                                                                            | Increments the user's two-step counter, and locks according to `organization_settings`                                                                                                                                                                                                                                                    |
| `auth_complete_two_step(challenge_token text, assertion…, trust_device boolean, ip, user_agent)`                  | Raw challenge token **and** a `two_step` assertion whose `sub` is the challenge's user and whose `ctx` is the challenge ID | The challenge must be unexpired and unconsumed, and the user unlocked. Consumes the challenge, creates a two-step-verified session, and optionally a trusted device. Returns the tokens                                                                                                                                     |
| `auth_complete_two_step_recovery(challenge_token text, recovery_code text, trust_device boolean, ip, user_agent)` | Raw challenge token **and** an unused recovery code, checked in the database                   | Same preconditions. A wrong code increments the counter inside the function and returns nothing. A correct code is marked used                                                                                                                                                                                                            |
| `auth_inspect_invitation(token text)`                                                                            | Raw invitation token                                                                           | Organization name, email, display name, expiry and sign-in methods                                                                                                                                                                                                                                                                        |
| `auth_accept_invitation(token text, password_hash text, ip, user_agent)`                                         | Raw invitation token; user `invited`; no confirmed authenticator                               | Sets the password, activates the user, marks the invitation accepted, and creates a session that is not two-step verified                                                                                                                                                                                                                 |
| `auth_accept_invitation_google(token text, issuer text, subject text, assertion…, ip, user_agent)`                | Raw invitation token **and** a `link_google` assertion whose `sub` is the invitation's user    | Links the Google identity, activates the user, accepts the invitation and creates a session                                                                                                                                                                                                                                               |
| `auth_confirm_password_reset(token text, password_hash text)`                                                    | Raw reset token                                                                                | Sets the password and marks the token used. The D10 trigger revokes all sessions and trusted devices. No session is created                                                                                                                                                                                                               |

`auth_sign_in` rules:

1. Reset the user's failure counter.
2. Work out whether the user is privileged: true if they hold a role with `requires_two_step`. This is derived in the database, never passed in.
3. Refuse `keep_signed_in` for privileged users.
4. Check the trusted-device token, if one was presented. It is valid only if its hash matches, it belongs to the same user and company, and it is unrevoked and unexpired.
5. If the user has a confirmed authenticator and no valid trusted device: create a challenge, and return `two_step_required` with the challenge token.
6. Otherwise create a session, and return it. The session is two-step verified only if a valid trusted device was presented. The result includes `enrolment_required` when the user is privileged but not enrolled.

**Google invitation flow.** `oidc_sign_in_flows` stores the raw invitation token encrypted, in a new `invitation_token_ciphertext` column that replaces `invitation_token_hash`, the same way it already stores the PKCE verifier. The callback can then present the raw token.

**Password reset requests are not in 00008.** They need the mailer and an encrypted outbox:

- `auth_request_password_reset` writes the raw token, encrypted with the mailer's public key, to `app.auth_email_outbox`;
- no API role can read that table;
- each user has at most one outstanding reset.

Prompt 07 must not ship a reset-request path in which any API role chooses or sees a reset token.

### 11.3 `acube_platform` (no table privileges)

Every function except sign-in and the account lookup takes the raw platform session token. The function checks that the session is unrevoked, both its idle and absolute expiries are in the future, and its admin is active. "Verified session" in the table below additionally requires `mfa_verified_at`. The actor always comes from the session.

| Function                                                                                                                                                       | Authorization                                                         | Effect                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `platform_find_account(email text)`                                                                                                                            | None (lookup)                                                         | Admin ID, status, Argon2id hash, lockout state                                                                                                                                                                                                                                           |
| `platform_record_sign_in_failure(admin_id uuid)`                                                                                                               | None                                                                  | Increments the counter and applies the platform lockout parameters                                                                                                                                                                                                                       |
| `platform_sign_in(assertion…, ip, user_agent)`                                                                                                                 | `platform_sign_in` assertion                                          | Resets the counter and creates an unverified platform session. Returns the token, and whether an authenticator is confirmed. Audited                                                                                                                                                     |
| `platform_session(token)`                                                                                                                                      | Session                                                               | Session and admin summary                                                                                                                                                                                                                                                                |
| `platform_sign_out(token)`                                                                                                                                     | Session                                                               | Revokes the session. Audited                                                                                                                                                                                                                                                             |
| `platform_start_totp_enrolment(token, secret_ciphertext bytea)`                                                                                                | Session; no confirmed authenticator                                   | Stores the pending secret                                                                                                                                                                                                                                                                |
| `platform_confirm_totp_enrolment(token, assertion…) returns (token text, codes text[])`                                                                        | Session **and** a `platform_totp_enrol` assertion for the pending secret | Confirms the authenticator, generates recovery codes, and rotates to a verified session. Audited                                                                                                                                                                                      |
| `platform_two_step_context(token)`                                                                                                                             | Session                                                               | Encrypted secret and lock state                                                                                                                                                                                                                                                          |
| `platform_record_two_step_failure(token)`                                                                                                                      | Session                                                               | Increments the counter and applies the platform two-step lock                                                                                                                                                                                                                            |
| `platform_complete_two_step(token, assertion…) returns text`                                                                                                   | Session **and** a `platform_two_step` assertion whose `ctx` is the session ID | Rotates to a verified session. Audited                                                                                                                                                                                                                                           |
| `platform_complete_two_step_recovery(token, recovery_code) returns text`                                                                                       | Session **and** an unused recovery code, checked in the database      | Wrong codes count toward the lock. A correct code works once. Rotates the session. Audited                                                                                                                                                                                               |
| `platform_regenerate_recovery_codes(token) returns text[]`                                                                                                     | Verified session                                                      | Replaces the recovery codes. Audited                                                                                                                                                                                                                                                     |
| `platform_list_tenants(token, status text, after_id uuid, page_size integer)`                                                                                  | Verified session                                                      | Tenant records only                                                                                                                                                                                                                                                                      |
| `platform_list_audit_events(token, after_id uuid, page_size integer)`                                                                                          | Verified session                                                      | Platform audit                                                                                                                                                                                                                                                                           |
| `platform_list_second_admin_requests(token, after_id uuid, page_size integer)` | Verified session | Open second-admin requests: request ID, company ID and name, creation and expiry times. Never the recipient's email (11.12 G) |
| `platform_list_suspension_requests(token, after_id uuid, page_size integer)`, `platform_action_suspension_request(token, request_id)`, `platform_dismiss_suspension_request(token, request_id)` | Verified session | Company ID and name, reason code, time and status only; never the target or requester (11.17) |
| `platform_create_tenant(token, name, legal_name, slug, prefix, timezone, admin_email, admin_display_name)` | Verified session | Section 11.10: default roles only; the token goes only to the encrypted mailer outbox |
| `platform_reissue_first_admin_invitation(token, tenant_id)`, `platform_fulfil_second_admin_request(token, request_id)` | Verified session | Sections 11.10 and 11.11. Never return tokens |
| `platform_suspend_tenant(token, tenant_id, reason)` (v14: also invalidates pending clearance attempts, 11.17), `platform_reactivate_tenant(token, tenant_id)` (restores no attempt)                                                            | Verified session                                                      | Audited in both logs                                                                                                                                                                                                                                                                     |

`platform_create_tenant`:

- creates the tenant, its settings, its employee ID sequence, its roles and their grants, the first admin user (status `invited`) and that user's invitation;
- takes no role or permission input; it copies the seeded default role set (11.10);
- never returns the raw invitation token, which goes only to the encrypted mailer outbox (11.10);
- is audited in both logs.

00008 seeds `app.permission_codes (code text PRIMARY KEY, scope text CHECK (scope IN ('tenant', 'platform')), delegation_policy text NOT NULL)` from the contract's permission catalogue. `db/scripts/check-permission-codes.mjs` fails if the two differ.

### 11.4 Owner only (no runtime grant)

- **Key management:** `install_assertion_key`, `retire_assertion_key`.
- **Maintenance:** `purge_consumed_assertions`; `purge_stale_bindings`, which deletes only rows whose process is no longer in `pg_stat_activity`.
- **Internal:** `verify_assertion`, `apply_tenant_policy`, `is_admin_equivalent`, `current_user_may_assign`.
- **Trigger functions:**
  - `set_updated_at`, `reject_change`;
  - `revoke_on_password_change` (D10): `AFTER UPDATE OF password_hash ON password_credentials FOR EACH ROW WHEN (OLD.password_hash IS DISTINCT FROM NEW.password_hash)`. It revokes the user's sessions and trusted devices in the same transaction;
  - `guard_recovery_code`: a used code can never be reused or changed.

### 11.5 Role delegation (owner decisions, 2026-12-06)

**Two kinds of grant.** `role_permissions` gains `grant_kind text NOT NULL CHECK (grant_kind IN ('use', 'may_assign'))`, and its primary key becomes `(role_id, permission_code, grant_kind)`.

- **`use`** authorizes operations and data, exactly as today. `current_user_has_permission(code)` and every Go policy function read `use` rows only.
- **`may_assign`** only authorizes assigning roles that contain that code. It never authorizes viewing data, calling an operation, reaching an API or bypassing ordinary authorization. No API or policy function reads it except the delegation checks below.

**Schema fit.** The existing schema represents this model without restructuring:

- `role_permissions` gains the `grant_kind` column. Existing rows become `use`. The primary key is widened, and a foreign key to `app.permission_codes` is added.
- `user_roles` gains `granted_by uuid` (null only for grants made by `platform_create_tenant`) and `granted_at`.
- Every reader of `role_permissions` filters `grant_kind = 'use'`. This includes the sqlc query `ListUserGrants` in `db/queries/access.sql` and `current_user_has_permission`. Two checks enforce the filter:

- a catalog test covers views and functions;
- a static check in `db/scripts/check-queries.mjs` covers `db/queries/*.sql`, which `pg_catalog` cannot see.

`grant_kind` has no default. The sqlc writes `CreateRole`, `AddRolePermission`, `AssignRole`, `AddRoleBranch` and `RemoveRole` are removed, because `acube_app` becomes read-only on these tables. Seeding uses `platform_create_tenant`.

**Scope of a code.** `role_permissions` carries `scope text NOT NULL DEFAULT 'tenant' CHECK (scope = 'tenant')`, with a foreign key `(permission_code, scope)` to `app.permission_codes (code, scope)` `ON DELETE RESTRICT`. That rules out platform codes in tenant roles, and forces D-10 migrations to remove grants explicitly. Index `(tenant_id, role_id, grant_kind)`. `user_roles.granted_by` is a composite foreign key `(tenant_id, granted_by)` to `users`. A trigger allows a null value only inside `platform_create_tenant`.

`app.permission_codes.delegation_policy` takes the values:

- `admin_assignable`: added to admin-equivalent roles' `may_assign`;
- `not_assignable`: reserved; using it for a tenant code requires an owner decision, because it would make admin-equivalence impossible.

**Effective rights.** A user's effective `use` and `may_assign` rights are the union of the corresponding rows over all of their roles.

**Organization-admin-equivalent** is defined only by effective rights, never by role name, label or ID (owner decisions of 2026-12-06 and 2026-12-07). It requires all three of:

- effective `use` of `users.manage` through grants covering **all branches**;
- effective `use` of `access.roles.assign` through grants covering **all branches**;
- effective `may_assign` of every tenant permission in `app.permission_codes`, meaning every code whose scope is `tenant`.

Branch-limited holders are never admin-equivalent (11.14). The definition ignores account status; D-3 and the approver rules add "active" where needed. `app.is_admin_equivalent(user_id)` implements it, and is the only definition used. Both `app.is_admin_equivalent` and `app.current_user_may_assign(code)` are internal: owner-only, with no runtime grant. They are listed in section 11.4 and in the P11 expectations.

**Rules enforced in PostgreSQL:**

| # | Rule | Where |
| --- | --- | --- |
| D-1 | An assigner may grant a role only if they hold effective `may_assign` for **every** code in that role, of either kind. One missing code rejects the whole assignment; nothing is ever granted in reduced form | `admin_grant_user_role`, and any bulk variant, which applies the rule to each role and is all-or-nothing |
| D-2 | Nobody may assign, remove or change their own roles | `admin_grant_user_role`, `admin_revoke_user_role`; Prompt 07's role-permission editor refuses to edit a role the caller holds |
| D-3 | The company must always keep at least one **active** admin-equivalent user. A grant removal, a disable, or (Prompt 07) a role-permission edit that would leave none is refused | `admin_revoke_user_role`, `admin_set_user_status`, Prompt 07 role editing |
| D-4 | Invitations cannot bypass delegation. Grants made to an invited user record `granted_by`. When the invitation is accepted, each grant is checked again against the granter's **current** rights: the granter is still active, holds `use` of `access.roles.assign` with sufficient branch scope (D-12), holds `may_assign` for every code in the role, and is not the invitee. Approval-gated grants are also checked under 11.7 and 11.12. The outcomes are fixed in 11.12 D: the account is activated; a failed ordinary grant is deleted and audited; a failed gated grant becomes a new `pending` request | `auth_accept_invitation`, `auth_accept_invitation_google` |
| D-5 | Changes are serialized per company: every function that can change role grants, user status or role permissions, and both invitation-acceptance functions, first locks the company's `tenants` row with `SELECT … FOR NO KEY UPDATE`. This lock serializes these functions against each other without blocking the `FOR KEY SHARE` locks that ordinary foreign-key checks take. Each of these functions refuses to run unless `current_setting('transaction_isolation') = 'read committed'`, so that the check after the lock sees committed data rather than a snapshot taken at bind time. Two concurrent demotions therefore cannot both pass the last-admin check | All of the above, plus `auth_accept_invitation*` |
| D-6 | Every grant, revoke and refused attempt writes an `audit_events` row with actor, target user, role, the role's codes before and after, and the outcome | All of the above |
| D-7 | Each migration that introduces a tenant permission code states its default delegation policy. It adds the matching `may_assign` row to **every role whose holders are admin-equivalent immediately before the migration**, identified by effective rights and never by role key. It then asserts that every company's count of active admin-equivalent users is unchanged. It also adds the row and to the role list that `platform_create_tenant` validates. There is no wildcard: a future code is never implicitly assignable | Migration review checklist; `db/scripts/check-permission-codes.mjs` fails if a tenant code lacks a stated policy |

**Further rules (v5 review):**

- **D-8 Editing roles.** Prompt 07's role-permission editor applies D-1 to every row it adds or removes, of either kind. The editor must hold effective `may_assign` for each changed code. A role the editor holds cannot be edited (D-2). The result must still leave an active admin-equivalent user (D-3).
- **D-9 Serialized invitation acceptance.** `auth_accept_invitation` and `auth_accept_invitation_google` lock the company's `tenants` row before re-checking the granter, and hold the lock through activation, the same lock every rights-changing function takes (D-5). A granter who is disabled, or loses rights concurrently, either commits first, so acceptance is refused, or waits.
- **D-10 Changes to the permission catalogue.** A migration that removes a tenant code, or changes its scope:
  - first removes or migrates the affected `role_permissions` rows;
  - then checks every company still has an active admin-equivalent user under the new catalogue, and fails otherwise.

  Because admin-equivalent means `may_assign` for every **current** tenant code, a removed code leaves the definition automatically. The migration lock serializes this with tenant changes.
- **D-11 Initial grants are audited too.** `platform_create_tenant` records the D-6 fields for each initial grant: the platform admin as actor, the target, the role and its codes. A failed creation is audited in the platform log.

**Default delegation.**

- The seeded default `org_admin` gets `may_assign` for every tenant code, and keeps only the `use` grants approved in the role matrix.
- Other default roles get no `may_assign` rows.
- `platform_create_tenant` makes the first admin-equivalent user. It is the only path that grants roles without a tenant assigner, it acts only on the new company, and it is not a bypass inside an existing company.

**Effect on two-step.** `current_user_has_permission` and `current_user_may_assign` return false when the bound user is privileged (holds a role with `requires_two_step`) and the bound session is not two-step verified. A stolen password for an unenrolled privileged account therefore unlocks no administrative function. `bind_session` returns `enrolment_required` for such sessions.

### 11.6 Other changes from the v4 reviews

- **Employee links.**
  - `acube_app` loses `UPDATE` on `employees.user_id` and `employees.employee_code`. Employee IDs are never changed (BR-HR-001).
  - `admin_link_employee_user(employee_id, user_id)` (permission `employees.invitations.create`) links only an employee that has no account to a user in status `invited` who is linked to no other employee. An employee can never be pointed at an existing active account.
  - Gate 1 correction G1-1 (11.19) removes `acube_app`'s `INSERT` and `DELETE` on `employees`, which otherwise defeated both rules.
- **Re-authentication.** `app_change_password` and `app_remove_totp` require a `reauth` assertion: purpose `reauth`, `amr` `password` or `totp`, and `ctx` set to the bound session ID. The function refuses without it.
- **Code reuse.** `mfa_totp_factors` and `platform_users` record `last_totp_step`. For TOTP-based purposes, `ctx` carries `<context>:<step>` (for example `<challenge id>:<step>`). The accepting function refuses a step that is not greater than the recorded one, then records it.
- **Audit actor.** The restrictive `INSERT` check on `audit_events` for `acube_app` becomes `actor_type = 'user' AND actor_user_id = (SELECT app.current_user_id())`. System and platform events are written only by definer functions.
- **Assertion consumption.**
  - `app.consumed_assertions` has a global primary key on `aid`, so one ID is used once across all purposes.
  - A row is inserted only after verification succeeds.
  - Rows are purged only after `expires_at`, which is at least the assertion's own expiry.
- **Enrolment.**
  - `app_start_totp_enrolment` and `app_confirm_totp_enrolment` refuse if the user already has a confirmed authenticator. Such a user never holds an unverified session: sign-in always issues a challenge.
  - Confirming the first authenticator is the user's first successful TOTP verification, so it marks the bound session verified.
  - Re-enrolment requires `app_remove_totp`, which needs a `reauth` assertion.
- **Platform admins.**
  - Platform admins are provisioned by the operator through owner-only functions:
    - `create_platform_admin(email, display_name, password_hash)` returns a one-time enrolment token;
    - `set_platform_admin_status(admin_id, status)`;
    - `reset_platform_admin_password(admin_id, password_hash)` revokes sessions and returns a new enrolment token.
  - `platform_start_totp_enrolment` requires that enrolment token when no authenticator is confirmed. A stolen platform password alone can therefore never produce a verified session.
  - Platform self-service password change has no contract operation yet and is deferred.
- **`platform_sign_in` checks**, in order:
  1. purpose `platform_sign_in` with `amr` `password`;
  2. `sub` equals an active platform admin;
  3. the platform lockout permits the attempt;
  4. the assertion is consumed in the same transaction that resets the counter and creates the session.
- **Password reset request** (specified now, built in Prompt 07 with the mailer):
  - `auth_request_password_reset(identifier text)` is granted to `acube_auth` only, and returns nothing. While the account has active recovery restrictions and its current email was set by a recovery, it sends nothing (11.17).
  - If an active account in an active company matches and it has no unexpired, unused reset, the function:
    1. generates a 32-byte token in the database;
    2. stores its hash with expiry `password_reset_seconds` (D21);
    3. writes `app.auth_email_outbox (id, tenant_id, user_id, kind, payload_ciphertext bytea, created_at, sent_at)`, where `payload_ciphertext = ext.pgp_pub_encrypt(token, mailer public key)`.
  - `app.auth_email_outbox` is readable only by a future `acube_mailer` role, through `mailer_claim_next()` and `mailer_mark_sent(id)`.
  - The mailer's private key lives only in the mailer's secrets.
  - A database lock on the user row makes the "one outstanding reset" check atomic.
- **Functions Prompt 07 will need. They are added as named, permission-checked functions, never as table grants:**
  - admin reset of a lost authenticator;
  - admin unlock of a locked account;
  - `admin_revoke_invitation`;
  - admin listing of another user's sessions (screen 15-03);
  - admin change of an active user's email;
  - unlinking a Google identity;
  - role-permission editing.

  Each needs its permission code confirmed against the contract. Some need an owner decision, recorded in SECURITY_FINDINGS.md.

### 11.7 Sensitive-role approval (owner decisions, 2026-12-07)

**Sensitive codes.** `app.permission_codes` gains `sensitive boolean NOT NULL`, with no default. It is seeded `true` for:

- `employees.bank.view`, `employees.bank.manage`;
- `employees.records.view`, `employees.records.manage`;
- `employees.documents.view`, `employees.documents.manage`;
- `projects.billing.view`, `projects.billing.manage`.

Every other current code is seeded `false`. A migration that adds a code must state `sensitive` explicitly; the column has no default, and `check-permission-codes.mjs` fails without the value. A role is **sensitive** when its `use` rows contain at least one sensitive code. A role is also **approval-gated** when it holds `may_assign` for a sensitive code (Trigger B, 11.12 A). `may_assign` never grants access to data.

**Roles carry a version.** `roles.permission_version bigint NOT NULL DEFAULT 1` increases with every change to the role's `role_permissions`, through an owner-only trigger. The version identifies the exact permission set that was approved.

**Requests.** A new tenant table, `role_grant_requests`:

| Column | Meaning |
| --- | --- |
| `id`, `tenant_id` | Identity |
| `target_user_id`, `role_id`, `all_branches`, `branch_ids uuid[]` | What would be granted |
| `role_version`, `use_codes text[]` | Snapshot of the role when requested (sorted) |
| `requested_by`, `requested_at` | Requester |
| `status` | `pending`, `approved`, `rejected`, `cancelled`, `invalidated` |
| `decided_by`, `decided_at`, `decision_reason` | Approver or rejecter |
| `user_role_id` | The grant created on approval |

Requests are immutable apart from their decision. Changing what is requested means cancelling and requesting again; that is the "request version". There is no automatic expiry (owner: no invented timeouts).

**State transitions.** Every transition locks the company row (D-5), requires read-committed isolation, and is audited (D-6):

| From | Event | To | Who | Conditions checked in PostgreSQL |
| --- | --- | --- | --- | --- |
| — | `admin_grant_user_role` for a sensitive role | `pending` | Requester | D-1 (may-assign for every code), D-2 (not self), D-12 (branch scope), session two-step verified. No grant is created. Admin-equivalent users are notified |
| `pending` | `admin_approve_role_grant(request_id, role_version)` | `approved` | Approver | Approver is an active admin-equivalent user with a two-step-verified session, and is neither the requester nor the target. Requester still active and still passes D-1, D-12 and `use` of `access.roles.assign`. The role's current `permission_version` equals the request's `role_version` and the given `role_version`. Target still in the company and `active` or `invited`. Creates the `user_roles` row with `granted_by`, `approved_by` and `approved_role_version`. Notifies the requester, the target and the admin-equivalent users |
| `pending` | `admin_reject_role_grant(request_id, reason)` | `rejected` | Any active admin-equivalent user other than the requester | Reason required |
| `pending` | `admin_cancel_role_grant(request_id)` | `cancelled` | Requester | — |
| `pending` | Role permissions changed, requester disabled or no longer entitled, target removed, branch removed | `invalidated` | Trigger, or the next function that sees it | Checked again at every approval; the trigger on `role_permissions` invalidates open requests for that role |

**Invited targets.** An approved grant to an invited user takes effect only when the invitation is accepted. At acceptance (D-9), each grant whose role is sensitive is checked again:

- the role's `permission_version` still equals `approved_role_version`;
- the approver is still an active admin-equivalent user;
- the requester is still active and still passes D-1 and D-12.

If a check fails, acceptance still activates the account, but that grant is deleted and replaced by a new `pending` request. Sensitive access never activates on stale approval.

**After activation.**

- Editing a role (Prompt 07) to add a sensitive `use` code creates a role-change request with the same approval rules. While that request is open, the existing grants keep the old permission set.
- Revoking a sensitive role, or removing a sensitive code, takes effect immediately and needs no approval. D-3 still applies, and so does the dominance rule (11.8).

**Single-admin companies.** Sensitive requests stay `pending` until a second, independent admin-equivalent user exists, which is possible only through the bootstrap in 11.11 and 11.12 G, because creating an admin-equivalent user by any other path needs approval (Trigger A). There is no timeout, no emergency bypass and no self-approval.

**Limit, recorded as residual risk R-DEL-1.** The database enforces distinct accounts, not distinct people. Two-person approval stops one admin acting alone through their own account. It does not stop one person who controls two admin accounts. In particular, the second-admin bootstrap (11.11) lets a sole admin name any email address, including one they control. There, the platform admin who fulfils the request is the only second party, and the email comparison is the only identity check. Audit in both logs and notifications are the detective controls.

### 11.8 Acting on other users: the dominance rule (owner decision, 2026-12-07)

A function that acts on another user requires both:

- the function's permission code as a `use` right;
- that the actor **dominates** the target.

The actor dominates the target when the actor holds effective `may_assign` for every code, of either kind, that the target effectively holds. Nobody may perform these actions on themselves; self-service has its own functions (11.1).

| Function | Extra rule |
| --- | --- |
| `admin_revoke_user_role` | The actor needs `may_assign` for every code in the role being removed (the role, not the whole user). Not self |
| `admin_set_user_status`, `admin_revoke_user_sessions` | Dominance. Not self |
| Prompt 07: admin authenticator reset, unlock, email change, revoking an invitation, listing another user's sessions | Dominance. Not self |

Admin-equivalent users dominate each other, so one admin can disable another, subject to D-3. A user whose rights are narrower cannot act against a broader one.

### 11.9 Branch scope in delegation (owner decision, 2026-12-07)

- **D-12.** The assigner's **assignment scope** is the union of branch scopes of their grants that include `use` of `access.roles.assign`. It is "all branches" if any such grant has `all_branches`.
- A grant with `all_branches` requires an assignment scope of "all branches". Otherwise every requested branch must lie inside the assigner's assignment scope.
- The branch check and the `may_assign` check (D-1) are independent; both must pass.
- The same check applies to:
  - single and bulk grants;
  - approval (the requester is re-checked at the time of approval);
  - invitation acceptance (D-4);
  - Prompt 07 changes to an existing grant's branches.
- Branches are re-checked against the company at each of those points, and every check runs under the company lock (D-5).

### 11.10 Creating a company and recovering its first admin (owner decision, 2026-12-07)

**Default roles only.** `platform_create_tenant(token, name, legal_name, slug, prefix, timezone, admin_email, admin_display_name)` has no role or permission input. It copies the version-controlled default role set from owner-only seed tables:

- `app.default_roles (key, name, requires_two_step)`;
- `app.default_role_permissions (role_key, permission_code, grant_kind)`.

00008 seeds those tables from the approved role matrix. A test asserts their exact contents, so a change needs a reviewed migration.

**What creation does:**

- makes the first admin user (status `invited`), and records `tenants.first_admin_user_id` and `tenants.first_admin_email`;
- grants that user `org_admin` with `granted_by` null and provenance `bootstrap_first_admin`, which the 11.7 and D-4 checks accept only for this user;
- creates the invitation.

**Tokens never reach the platform.** The raw invitation token is not returned to the platform API. It is written only to `app.auth_email_outbox`, encrypted to the mailer's public key (11.6). This applies to every platform function that issues an invitation, so platform SQL can never obtain a credential for a company.

**Re-issuing the first admin's invitation.** `platform_reissue_first_admin_invitation(token, tenant_id)`:

- needs a verified platform session;
- locks the company row, and requires all of:
  - the company is `active`;
  - the first admin is still `invited`;
  - their email still equals `first_admin_email`;
  - the company has no active admin-equivalent user;
  - at least `first_admin_reissue_min_seconds` (D21) have passed since the last re-issue;
- revokes every open invitation for that user, then creates one new invitation, with expiry from `invitation_max_seconds`, delivered through the outbox;
- takes no user, email or role input;
- is audited in both logs with the previous and new invitation states, and writes the first-admin notification to the outbox.

A partial unique index allows only one open invitation per user.

### 11.11 Second administrator for single-admin companies (owner decisions, 2026-12-07)

**New tenant table** `second_admin_requests`:

- `id`, `tenant_id`, `requested_by`, `email`, `display_name`;
- `status` (`open`, `fulfilled`, `completed`, `cancelled`, `expired`, `void`; see 11.12 G);
- `created_at`, `expires_at`;
- `fulfilled_by` (platform admin), `fulfilled_at`, `invitation_id`, `user_role_id`.

A partial unique index allows one `open` request per company. Email and display name are immutable.

**Request: `admin_request_second_admin(email, display_name)`**, an `acube_app` function. The caller must:

- be an active admin-equivalent user;
- have a two-step-verified session;
- be the company's **only** active admin-equivalent user.

The request's lifetime is `second_admin_request_seconds` (D21). The email is validated, and a taken email returns the generic error, with the single exception defined below under "Expired invitation and the pending account". The caller cannot choose a role or a company. `admin_cancel_second_admin_request()` cancels it. A new request is allowed whenever the company has exactly one active admin-equivalent user and no `open` or `fulfilled` request (11.12 G).

**Fulfilment: `platform_fulfil_second_admin_request(token, request_id)`**, an `acube_platform` function. It needs a verified platform session and takes no other input. Under the company lock it re-checks:

- the request is open and unexpired;
- the company is `active`, **or** it is `suspended` and the request's `created_at` is earlier than `tenants.suspended_at` (a request filed before the current suspension, 11.17). A request filed during a suspension can never exist, because filing requires an active company;
- the company still has exactly one active admin-equivalent user, who is the requester;
- the platform admin's email differs, case-insensitively, from the requester's and the recipient's. This is the "same person" check where identity evidence exists.

It then, atomically:

1. creates the invited user from the request's email and display name, or, for an eligible pending account (below), uses that existing account;
2. grants the **seeded default** `org_admin` role, at its current `permission_version`, with provenance `bootstrap_second_admin`;
3. writes a dedicated record, `app.bootstrap_authorizations`, holding request ID, tenant, requester, platform admin, role ID, role version and time;
4. creates a **new** invitation, with a new token and `expires_at` = fulfilment time + `second_admin_invitation_seconds`, and puts the token in the mailer outbox;
5. marks the request fulfilled.

The function never returns the token.

**Acceptance.** When the second admin accepts, PostgreSQL re-checks, under the company lock:

1. the company is `active` (acceptance during a suspension is refused, 11.17), and the requester is still active;
2. the requester is still the only active admin-equivalent user;
3. the invitee is the request's recipient, the same user and email;
4. the request and invitation are valid, unexpired and unrevoked;
5. `org_admin` is still the seeded default: its codes equal `app.default_role_permissions` for `org_admin`, and `permission_version` equals the recorded version;
6. the platform admin who fulfilled it is still an active platform admin;
7. the bootstrap authorization record is unused, and is then marked used.

If any check fails, the account is still activated, but the `org_admin` grant is replaced by a `pending` request (11.7). The request is marked `void`, and a fresh request or the ordinary approval is needed.

**Expired invitation and the pending account (owner decision, 2026-12-07, recorded after the freeze).**

*Expiry clocks.* Two separate, approved clocks apply (section 10). Neither pauses during a suspension.

| Clock | Starts | Ends | Governs |
| --- | --- | --- | --- |
| `second_admin_request_seconds` (604,800) | Request creation | Fulfilment, or expiry (status `expired`) | Platform fulfilment only |
| `second_admin_invitation_seconds` (259,200) | Fulfilment | Acceptance, or expiry (request becomes `void`) | Acceptance only. Acceptance is also refused while the company is suspended (11.17) |

*What expiry does.* When the invitation passes its `expires_at` unaccepted, the next function that reads it, under the company lock, does all of the following atomically. A Prompt 09 job may run the same step.

1. **The invitation.** It stays as it is. Its row is never deleted, never accepted, and never re-issued, extended or reactivated (11.12 C).
2. **The request.** It becomes `void`, and its bootstrap authorization record is marked void, so it can never be used.
3. **The grant.** The account's `bootstrap_second_admin` `org_admin` grant is deleted, as a failed grant is deleted in 11.12, so the pending account holds no right, active or latent.
4. **Audit.** Every step is audited in both logs: request ID, invitation ID, user ID, grant details and time, with no token. The requester is notified.

*The pending account.* The `users` row stays in status `invited`. It is never deleted (11.18), and it keeps its email, so platform-wide email uniqueness is unchanged (BR-AUTH-004). It cannot authenticate:

- it has no password credential, authenticator or Google link, because those are created only at acceptance (11.2);
- session, Google-identity and reset-token lookups require status `active`. This is the existing behaviour in `db/migrations/00004_identity_access.sql`, carried into 00008;
- `auth_sign_in` refuses any user not in status `active`, and a password-reset request for such a user sends nothing.

The sticky `recovery_protected` flag stays set, as 11.16 requires. It restores no access.

*The same email in a later request.* `admin_request_second_admin` accepts an email that is already taken **only** when it belongs to an eligible pending account. Under the company lock, all of these must hold:

- the account is in the same company, in status `invited`;
- it holds no credential, authenticator, Google link or role grant;
- it has no open invitation;
- it was the recipient of an earlier second-admin request of that company, now `void` or `expired`.

Any other taken email, including one in another company, returns the generic error, unchanged.

The request still goes through the full 11.11 eligibility checks, and fulfilment re-checks both those checks and the conditions above. Fulfilment then uses the existing account: the same user ID and the same, immutable email. Invitations are bound to that account and its email, so they can never move to another address.

The new cycle inherits nothing from the expired one:

- it has a new request ID;
- it gets a fresh `org_admin` grant with `bootstrap_second_admin` provenance;
- it gets a new `app.bootstrap_authorizations` record;
- it gets a new invitation, with a new token and a fresh 72-hour expiry.

Acceptance matches the new request, invitation and authorization IDs exactly (11.12 G).

*History.* Earlier requests, invitations, authorization records and audit events are all kept.

*Password reset for the pending account.* The owner resolved the earlier conflict on 2026-12-07: password-reset requests are refused for every account that is not active, including `invited` (11.16, "No other path"; 11.6). The existing `app.find_password_reset` in 00004 already requires status `active`.

**Scope of the exception.** It covers only `bootstrap_first_admin` and `bootstrap_second_admin`, and only the default `org_admin` role. It never approves another grant, a role change, or a custom role.

**Audit and notifications.** Request, cancellation, expiry, fulfilment and acceptance are audited in both logs. Each entry records the company, requester, recipient, request ID, platform admin, role, times and outcome. The requester and the recipient are notified. No token is logged.

### 11.12 Changes in v7 (owner decisions and v6 reviews, 2026-12-07)

v8 corrected the earlier sections to match these rules, so no override clause is needed.

**A. When approval is required (owner decision, extends 11.7).**

`app.approval_required(change)` compares each affected user's **effective state** before and after the change. A different active admin-equivalent user must approve if, for any affected user, the change would do any of these:

| Trigger | Condition on the resulting effective state |
| --- | --- |
| A | The user becomes organization-admin-equivalent (section 11.5 definition) and was not before |
| B | The user gains `may_assign` for a sensitive code they did not have |
| C | The user gains `use` of a sensitive code they did not have |

**What counts as a change:** a grant, a bulk grant, a role edit, a change to a grant's branches, an invitation that carries grants, and the acceptance of such an invitation.

**What counts as effective state:**

- the user's active grants;
- approved grants that are waiting only for invitation acceptance;
- the branch scope of each.

**Who is affected:**

- for a grant, the target;
- for a role edit, every current holder of the role, including approved-but-inactive grants, plus the role definition itself. A role edit that adds a sensitive `use` code, or `may_assign` for a sensitive code, needs approval even if the role has no holders.

**Bulk operations** produce one request covering the whole set. Approval is all-or-nothing.

Because Trigger A applies to every path, a sole admin cannot create a second admin-equivalent user without approval, whether through role editing, combining roles, splitting `users.manage` and `access.roles.assign` across roles, or bulk changes. The only exception is 11.11, which is limited to the default `org_admin` role and never applies to later grants or edits.

`may_assign` still never implies `use`. A migration that adds a sensitive code states its delegation and approval policy (D-7).

**B. Role-change requests** (Prompt 07's editor; the table and functions are created now).

- `role_change_requests` holds:
  - `id`, `tenant_id`, `role_id`, `base_permission_version`;
  - `proposed jsonb`: the complete new set of (code, kind) pairs, sorted;
  - `requested_by`, the status (as in 11.7), and the decision fields.
- `admin_request_role_change(role_id, proposed)` checks:
  - D-2 (the requester does not hold the role);
  - D-8 (`may_assign` for every changed code);
  - D-3 (an admin-equivalent user remains).

  If `approval_required` is false, the change applies at once. Otherwise the request is stored as pending.
- `admin_approve_role_change(request_id, base_permission_version)`:
  - the approver is an active admin-equivalent user with a verified session;
  - the approver is not the requester, and **holds neither the role nor an approved-but-inactive grant of it**;
  - under the company lock, the role's version must still equal `base_permission_version`. D-3, D-8 and the requester's rights are checked again.

  The change applies atomically, increases `permission_version`, and invalidates every other open request (grant or change) bound to that role.

**C. Invitations never hand a token to an API caller, and never move an approval.**

- `admin_issue_invitation` no longer returns a token. Every invitation token, tenant or platform, goes only to `app.auth_email_outbox`, encrypted to the mailer key (11.6).
- An invited user's email is fixed when the account is created. Re-issuing an invitation:
  - goes to the same user and email;
  - revokes the open invitation first;
  - requires dominance over the target's effective state, including approved-but-inactive grants (11.8);
  - is refused while the user holds a grant with `bootstrap_first_admin` or `bootstrap_second_admin` provenance. Those use only 11.10 and 11.11.
- Every approval records `target_user_id`, the target's email, the role or proposed set, `role_version`, the branch scope and the request ID.
- At acceptance (D-9) the function checks all of these again. If the recipient, effective set, sensitivity classification, branch scope or role definition differs, the approval is invalidated.
- A re-issue never extends an approval that was revoked or invalidated.

**D. Acceptance outcomes, stated once.** Acceptance always runs in **one transaction**, with this lock order:

1. the company row (`FOR NO KEY UPDATE`);
2. the invitation row;
3. any bootstrap authorization row;
4. any second-admin request row.

Every grant the invitee will receive is checked again (D-4, D-12, 11.7, 11.12 A and C):

- a non-gated grant that fails is deleted, audited, and the admins are notified;
- a gated grant that fails is replaced by a new `pending` request;
- the account is activated in both cases;
- a bootstrap grant that fails voids its authorization and request (11.11).

All of these outcomes commit together, or not at all. A second acceptance fails, because the invitation is already accepted.

**E. Dominance includes latent authority.** For 11.8, a target's held codes include approved grants waiting for invitation acceptance.

**F. Grants that already exist.** A grant request for a role the target already holds is refused when requested and again at approval.

**G. Repeating the second-admin bootstrap (owner decision).**

- **Statuses:** `open` (waiting for the platform), `fulfilled` (waiting for acceptance), `completed`, `cancelled`, `expired`, `void`.
- **Uniqueness:** the partial unique index covers `status IN ('open', 'fulfilled')`, giving one active request per company. A company may run the process again whenever both are true:
  - it has exactly one active admin-equivalent user;
  - it has no `open` or `fulfilled` request.
- **No usage cap:** there is no frequency limit and no lifetime limit. Each cycle has its own request ID and its own authorization record. Records from earlier cycles can never satisfy a later one, because acceptance matches `request_id`, `invitation_id` and the authorization ID exactly.
- **Expiry:** an `open` request past `expires_at` becomes `expired`, lazily, under the company lock, in any function that reads it. The expiry keeps running during a suspension, with no pause (owner decision, 2026-12-07); after reactivation a new request can be filed. After fulfilment, the invitation's expiry governs (`second_admin_invitation_seconds`, approved 259,200, starting at fulfilment). If the invitation expires unaccepted, the request becomes `void`, with the effects in 11.11, "Expired invitation and the pending account".
- **Visibility for the platform:** `platform_list_second_admin_requests(token, after_id, page_size)` shows open requests to verified platform admins. It returns the request ID, company ID and name, and the creation and expiry times. It never returns the recipient's email or any other company data.

**H. Migrations that change the catalogue (fixes D-7 and D-10).** These migrations:

- take the locks listed in 11.15 (fixed order, `lock_timeout`, maintenance window) before checking the admin set;
- update `app.default_role_permissions` alongside the tenants' roles, so 11.11 check 5 still matches;
- rely on the statement-level `permission_version` trigger. Every role whose permissions change invalidates its open approvals, and that is expected behaviour.

**I. Re-issuing the first admin's invitation (fixes 11.10).** `tenants.first_admin_last_reissued_at` records the last re-issue. It is read and updated under the company lock, together with revoking the old invitation and creating the new one.

**J. Limits.** See R-DEL-1 in 11.7. It is the single authoritative statement, and covers the email-only "same person" check in 11.11.

### 11.13 Account recovery and restoration need approval (owner decision, 2026-12-07)

**A target is protected** if, judged by rights alone and ignoring account status, they are admin-equivalent, or hold any sensitive `use` or `may_assign` right. Approved-but-inactive grants and pending gated requests count, and so does the sticky `recovery_protected` flag (11.16 A).

**Gated actions.** On a protected target, these actions need approval:

- reactivating a disabled account;
- changing the email address;
- resetting or replacing the authenticator, or two-step recovery;
- unlinking the Google identity.

The approver must be an active admin-equivalent user (11.5) with a verified session, and neither the actor nor the target. On an unprotected target, these actions stay immediate, subject to dominance (11.8).

**Immediate actions.** These remove access, so they are always immediate. They are audited, and admin-equivalent users are notified:

- disabling an account;
- revoking sessions and trusted devices;
- revoking roles;
- removing `use` or `may_assign` rights.

**Requests.** A new tenant table, `account_action_requests`:

| Column | Meaning |
| --- | --- |
| `id`, `tenant_id` | Identity |
| `actor_user_id`, `target_user_id` | Who asks, and who is affected |
| `action` | `reactivate`, `change_email`, `reset_authenticator`, `unlink_google`, `clear_protection` (11.16 A), `contain_disable`, `contain_revoke_sessions`, `contain_revoke_devices` (11.17) |
| `change jsonb` | The exact requested change, such as the new email. Immutable |
| `target_rights_digest bytea` | Canonical digest (11.16 E) of the target's effective triples, status, email, authenticator, Google link and lockout state when requested |
| `status` | `pending`, `approved` (executed), `rejected`, `cancelled`, `invalidated` |
| `decided_by`, `decided_at` | Approver |

**Functions:**

- `admin_request_account_action(target_user_id, action, change)`, an `acube_app` function. It checks:
  - the action's permission code;
  - dominance;
  - not self.

  An unprotected target is executed immediately; a protected target creates a pending request. Every Prompt 07 recovery handler must call this function, never a separate path.
- `admin_approve_account_action(request_id, target_rights_digest)`. Under the company lock (D-5) and in read-committed isolation, it re-checks:
  - the approver;
  - the actor's permission code and dominance;
  - that the target's current digest equals both the stored and the supplied digest, so any change to rights, status, email or authenticator invalidates the request.

  It then executes the action in the same transaction. A reset authenticator also revokes the target's sessions and trusted devices.
- `admin_reject_account_action` and `admin_cancel_account_action`.

**No other path.**

- `admin_set_user_status` performs reactivation of a protected target only through this workflow.
- Invitation re-issue never applies to active or disabled users (11.12 C).
- Password reset goes only to the stored email, which changes only through this workflow or clearance Step B (11.17). Reset is suppressed while restrictions are active and the email was set by a recovery.
- `auth_request_password_reset` refuses every account that is not in status `active` (`invited`, `disabled`, or any other non-active state), and every account whose company is not `active` (for example a suspended company). It sends nothing and returns the usual generic response. This matches 11.6 (owner decision, 2026-12-07, recorded after the freeze).

**Single-admin companies.** A sole admin cannot recover or reactivate another admin's account: there is no other approver. They use the second-admin bootstrap (11.11, 11.12 G). There is no self-approval.

**Prompt 07 obligations:**

- build the email-change, authenticator-reset, unlock and Google-unlink handlers on top of `admin_request_account_action`;
- add the matching contract operations and permission codes, each confirmed with the owner;
- add their tests to P29.

### 11.14 Branch-aware effective state (owner decision, 2026-12-07; fixes v7 review findings)

**Effective state is a set of (code, kind, scope) triples.** The scope is either "all branches" or a set of branch IDs.

- The triples are computed across every grant the user holds, whether active or approved-but-inactive.
- A user **gains** a right when a triple appears that is not covered by the previous state. Widening the branches of an existing code is a gain.
- Triggers B and C (11.12 A) apply to sensitive codes gained in this sense.
- Trigger A applies when the user becomes admin-equivalent under the definition in 11.5, which requires all-branch scope for `users.manage` and `access.roles.assign`.

**Branch-limited holders are never admin-equivalent.** That means they:

- cannot approve anything in 11.7, 11.12 or 11.13;
- do not count for D-3;
- cannot request, fulfil or receive the bootstrap.

Losing all-branch scope removes admin-equivalence at once. D-3 refuses any change that would leave no active admin-equivalent user, without exception (11.16 G).

**Trigger A ignores status.** It is evaluated on rights alone, so an inactive or disabled user with admin rights is already "admin-equivalent" for approval purposes. Their reactivation is governed by 11.13.

### 11.15 Consistency fixes in v8

- **Bulk approvals** exclude an approver who is any of the targets.
- **Role-change approvals** exclude an approver who holds the role in any form, active or approved-but-inactive, and so would gain a right indirectly.
- **Catalogue migrations** (11.12 H):
  - set `lock_timeout`;
  - take their locks in a fixed order: `role_permissions`, `user_roles`, `role_grant_requests`, `role_change_requests`, `account_action_requests`, `invitations`, `second_admin_requests`;
  - do not lock `users` (they read it under the lock order instead);
  - assert that each company's **set** of admin-equivalent users is unchanged, not just the count;
  - run in a maintenance window. A failed lock attempt aborts and is retried; it never leaves partial changes.
- **Acceptance** (11.12 D) finds the invitation by token hash **without a lock**, locks the company row, then locks and re-reads the invitation. This keeps the runtime order, company row first, the same everywhere.

### 11.16 Closing the recovery gaps (v8 reviews, 2026-12-07)

**A. Protection does not lapse when rights are removed.**

- `users.recovery_protected boolean NOT NULL DEFAULT false` is set whenever the user's **effective rights** make them protected: active or approved-but-inactive grants, never a pending request. It stays set when rights are later removed. It is set:
  - by a backfill in 00009, for every user protected at that moment;
  - by statement-level owner-only triggers on `user_roles`, `role_permissions` and `app.permission_codes`. These cover grants, approvals, bootstrap grants, invitation acceptance, role edits, and catalogue changes that add `may_assign` rows or reclassify a code as sensitive;
  - by an explicit step in every 11.15 catalogue migration, which recomputes the flag before the migration commits.
- 11.13 treats a target as protected if either:
  - they are protected now, which includes approved-but-inactive grants **and pending gated requests** for them (a pending request protects while it is open, but never sets the sticky flag); or
  - `recovery_protected` is set.
- The flag is cleared only by an approved account action, `clear_protection`, which is refused while the target is protected now. The rules of 11.13 apply: approval by an admin-equivalent user who is neither the actor nor the target, bound to the target digest. Clearing is audited.
- So "strip the rights, recover the account, restore the rights" needs approval at the recovery step, not only at the restore step.

**B. Recovery and pending grants cannot be interleaved.**

- Executing any 11.13 action on a user invalidates every open gated request (11.7, 11.12) whose target is that user.
- Grant approvals also bind the target's **account digest**, made of the fields an administrator can change: status, email, authenticator state and Google link. Lockout state is left out, so an outsider who fails sign-ins, or a holder who unlocks the account, cannot cancel pending approvals.
- Approval refuses a target whose account digest changed after the request was made.
- The check applies at approval only. Invitation acceptance changes status by definition, so it uses the 11.12 C and D checks instead.
- The approval screen data returned by the request listing includes the target's 11.13 actions since the request, or since their last protection change (Prompt 07 shows it).

**C. Protection is judged under the lock.**

- `admin_request_account_action` takes the company lock (D-5) and requires read-committed isolation.
- It decides "protected or not" under that lock, so it serializes with grant approvals and role edits.
- If the target is unprotected, the action executes in the same transaction.

**D. Approval executes once.** `admin_approve_account_action`, `admin_approve_role_grant` and `admin_approve_role_change` each:

- lock the company row, then the request row (`FOR UPDATE`);
- require `status = 'pending'`;
- execute the change and set the terminal status in the same transaction.

A concurrent or repeated approval waits, then sees a terminal status and fails with no side effects.

**E. Canonical digests.**

- `target_rights_digest` and the account digest are `bytea`: `sha256` over a canonical byte encoding, never JSON text.
- Each field is a one-byte type tag, followed by a 4-byte big-endian length, then UTF-8 bytes. A null is tag `0x00` with length 0.
- The order is fixed:
  1. a version byte;
  2. the triples, sorted by code, kind and scope. The scope field is the single byte `0x2A` (`*`) for all branches; otherwise the branch UUIDs as 16-byte binary values, sorted, and concatenated with no separator;
  3. status, lowercase email, authenticator state (none, pending or confirmed, plus the factor ID);
  4. the Google link (issuer and subject);
  5. lockout state (locked-until in Unix seconds, or null). The 11.13 digest only; the grant-approval account digest omits it;
  6. `recovery_protected`. The 11.13 digest only.
- A test vector is shared by the SQL and Go tests.

**F. Unlock is immediate.**

- Unlocking clears a lockout so the account's own holder can try again. It changes no credential and gives the actor no control, so it is immediate, audited and subject to dominance.
- It is not on the owner's gated list. Prompt 07 may not combine it with a credential change.

**G. Last-admin protection (D-3) is never relaxed for a change.**

- The only state with no active admin-equivalent user is a new company before its first admin accepts. It is not reached through a tenant function. Suspending a company blocks sign-in, but changes no user's status.
- During the second-admin bootstrap, the requester remains the active admin throughout.
- "Only active admin-equivalent user" in 11.11 and 11.12 G counts users in status `active`. A disabled former admin does not count, and their reactivation is gated (11.13, 11.16 A).

### 11.17 Cumulative recovery-actor restrictions (owner decisions, 2026-12-07)

**Recovery actions.** Exactly these count:

- `reactivate`;
- `change_email`;
- `reset_authenticator`;
- `unlink_google`.

A recovery action counts only when it succeeds and changes something. A no-op, such as reactivating an active user or setting the same email, is refused. `clear_protection` and unlock are not recovery actions.

**Credential versions (no timestamps).**

- `users.credential_epoch bigint NOT NULL DEFAULT 0` is a per-user counter. It increases by one, under the company lock, every time a credential changes:
  - a password is set or reset;
  - a TOTP factor is confirmed or removed;
  - a Google identity is linked or unlinked.
- Each credential row records the epoch at which it was set:
  - `password_credentials.set_epoch`;
  - `mfa_totp_factors.confirmed_epoch`;
  - `external_identities.linked_epoch`.
- Owner-only triggers maintain the epoch and these columns, and nothing else can write them.
- **Every** set, replacement, removal and re-addition advances the epoch, including writing an identical value. Examples: Google unlink and re-link (even onto an old link row), and authenticator removal and re-enrolment. A re-added credential always gets a new epoch above any earlier baseline.
- The counter only increases. A trigger refuses any update that lowers or resets `credential_epoch`, or any `*_epoch` column. No maintenance path resets it. A `bigint` overflow raises an error, so the change fails closed.
- **Lock order.** Every function that changes a credential takes the company lock (D-5) as its **first** action, before any other row lock. That includes `auth_confirm_password_reset`, invitation acceptance, enrolment and confirmation, `app_change_password`, Google linking, and every 11.13 action. The epoch trigger also takes the company lock, which is a no-op when it is already held. A per-function lock-order test in P32 detects any function that locks something else first.
- Transaction start times (`now()`, `updated_at`) are never used for ordering. Two transactions that overlap a recovery are ordered by the company lock.

**Restriction records.** `recovery_restrictions` is a tenant table:

| Column | Meaning |
| --- | --- |
| `id`, `tenant_id`, `target_user_id` | Scope: one target in one company |
| `actor_user_id` | The recoverer |
| `account_action_request_id`, `action`, `created_at` | The recovery that caused it |
| `baseline_epoch` | The target's `credential_epoch` **just before the first restriction** in the current active set. Later rows copy it unchanged |
| `cleared_at`, `cleared_by_auth_event_id` | Set only by clearance |

Rows are immutable apart from the two clearance columns, which an owner-only trigger enforces. Each successful recovery adds a row inside the same transaction.

- A later recovery by another actor **adds** that actor; it never moves or removes an earlier row.
- The baseline is captured once, at the first active restriction, and is never advanced by later recoveries, by administrator-assisted changes, or by anything else.
- The **restricted set** of a target is the set of actors with uncleared rows.

**What a restricted actor may not do** for that target. Each check runs under the company lock at request, approval and activation:

- request or approve a gated change (11.12 A), including through bulk grants, role edits affecting the target, invitations and their acceptance;
- request or approve any recovery action on the target. So a restricted actor can never recover the same account again, and a "repeat recovery" is impossible;
- request, approve or execute `clear_protection` on the target;
- **disable the target, revoke the target's sessions, or revoke their trusted devices** (owner decision, 2026-12-07). This applies wherever the action comes from: a direct call, a bulk operation, another database function, an API path, or a background job started for the restricted actor. Prompt 09 jobs carry the initiating actor and pass through the same functions.

  A refused attempt is audited with the actor, target, action, time and reason, and the other admin-equivalent users are notified. No token or credential appears in either.

  Admins outside the restricted set keep these protective actions, immediately and without approval, under the usual permission, all-branch and dominance checks. A sole admin who is restricted for a target loses these three actions for that target only, and keeps their other powers.

Other administrators who are not in the set may still request and approve, under the usual rules: all-branch admin-equivalence (11.14) and a second approver (11.7, 11.13). Each recovery they perform adds them to the set.

**Clearance needs two steps (owner decisions, 2026-12-07).** Restrictions clear only when **both** steps succeed:

- **Step A**, a qualifying fresh sign-in;
- **Step B**, fresh proof that the user owns their email.

**Step A: qualifying sign-in, in `auth_complete_two_step`.**

- `auth_sign_in` stores the consumed `sign_in` assertion ID, its `amr` and its `cv` on the new `two_step_challenges` row. They are stored only there.
- Under the company lock, `auth_complete_two_step` requires all of the following:
  1. the challenge's stored sign-in `cv` still equals the current `set_epoch` (for `password`) or `linked_epoch` (for `google`);
  2. the `two_step` assertion's `cv` equals the factor's current `confirmed_epoch`;
  3. both values are less than or equal to the active set's `baseline_epoch`.
- Any credential change for the user invalidates their open challenges. A challenge cannot be paired with another sign-in, because the binding is stored on it.
- If the user has active restrictions and all three checks pass, the function records an `authentication_events` row marked `qualifies_for_clearance`. It also creates a `clearance_attempts` row holding:
  - `id`, the target and the authentication event;
  - `session_id`: the session this sign-in created;
  - `restriction_ids`: the active set at that moment;
  - `email_changed_by_recovery`: true if any `change_email` recovery ran since the baseline;
  - `credential_epoch` at that moment;
  - status `pending`.
- **The restrictions stay in place.** The target and the admin-equivalent users are notified that recovery protection remains active until the email is verified.

**Step B: email ownership.** Only the qualifying session can do this. The functions belong to `acube_app` and act on the bound user only:

- **If `email_changed_by_recovery` is false:**
  - `app_request_email_confirmation()` creates a single-use token generated in the database.
  - The token goes to the **current** email through the encrypted outbox, and expires after `email_verification_seconds` (D21).
  - `app_confirm_email(token)` completes the step.
  - Having previously verified the email is not enough.
- **If `email_changed_by_recovery` is true:**
  - Confirming the current address is refused.
  - `app_request_email_change(new_email)` sends a single-use token to the **new** address through the outbox.
  - The new address must differ from every address set by a recovery since the baseline. It is validated, and a taken address gets the generic error.
  - `app_confirm_email_change(token)` sets the email and completes the step.
  - This change is initiated by the user themselves. No administrator approval is involved, and an administrator-assisted email change (11.13) never satisfies the step.

**Containment by a restricted actor (owner decision, 2026-12-07).**

A restricted actor cannot carry out these three actions on the target directly, but may **request** them:

- disabling the target;
- revoking the target's sessions;
- revoking the target's trusted devices.

The request uses `account_action_requests`, with actions `contain_disable`, `contain_revoke_sessions` and `contain_revoke_devices`.

**Approval.** The approver must be an active, all-branch admin-equivalent user with a verified session, who is neither the requester, nor the target, nor in the target's restricted set. Approval is bound to the target, the exact actions, the company, the request ID and the target digest. Any material change invalidates it.

**Execution.** Approval and execution are atomic, under the company lock. Both actors' rights and the target's state are re-checked.

**Pending clearance.** While the target has a pending clearance attempt, both filing a containment request and approving one are refused. Approval and execution are a single atomic step, so this mechanism never cancels or interferes with clearance.

An eligible approver is outside the restricted set by definition, so they can still act directly and immediately with their own rights. A direct disable or session revocation by such an unrestricted admin ends the qualifying session, which invalidates the pending attempt.

**Attempts end.** A pending attempt becomes `expired` at the end of its clearance window. The status is changed lazily, under the company lock, by any function that reads it. The user may also cancel the attempt with `app_cancel_clearance_attempt()`.

Expired or cancelled attempts release the containment block. No evidence from them is reused. Repeated Step A cycling is audited, and admin-equivalent users are notified once a user has started more than one attempt since their last clearance. This uses no numeric threshold: each new attempt after the first triggers the notification.

**Always immediate.** Revoking roles or permissions is never barred, because it removes access.

**D-3 applies to every path:**

- direct disables by unrestricted admins;
- approved containment;
- role and permission revocation.

A change that would leave no active admin-equivalent user is refused on any of them. "Immediate" means no approval is needed. It does not mean exempt from D-3.

**No eligible second approver.** The restricted actor:

- can still revoke roles immediately, subject to D-3;
- may use the second-admin bootstrap (11.11);
- may file a company suspension request, under the rules below.

There is no self-approval and no automatic bypass. Requests, approvals, refusals and executions are all audited, and admins are notified, with no credentials in either.

**Company suspension requests (owner decision, 2026-12-07).** This is an exceptional containment path, not a general facility.

`admin_request_company_suspension(target_user_id uuid, reason_code text)` is an `acube_app` function. Under the company lock, PostgreSQL checks all of:

- the requester is an active, all-branch admin-equivalent user with a verified session;
- the requester is in the restricted set for `target_user_id`;
- `app.has_eligible_containment_approver(target_user_id, requester_id)` returns false. This one owner-only predicate is the single definition, used both by request filing and by containment approval, under the company lock. It is true when an approver exists who is all of:
  - in status `active`;
  - all-branch admin-equivalent (11.5, 11.14);
  - not the requester and not the target;
  - not in the target's restricted set.

  A verified session is required only for the act of approving, not for eligibility;
- the company has no `open` request. A partial unique index enforces this too.

**Reason codes.** `reason_code` must be `hostile_or_compromised_account` or `other`. The function takes no free text, attachments or metadata.

**What is stored.** `company_suspension_requests (id, tenant_id, requested_by, target_user_id, reason_code, status, created_at, decided_at, decided_by_platform_user)`.

The target reference stays inside the tenant boundary:

- tenant audit records the requester, target and reason;
- platform audit records the company, request ID, reason code, platform admin and outcome, never the target or requester.

**Lifecycle.** Exactly these statuses, with transitions enforced by a trigger:

| From | To | How |
| --- | --- | --- |
| `open` | `actioned` | `platform_action_suspension_request(token, request_id)` by a verified platform admin, after the re-check below. It calls the approved suspension behaviour in the same transaction: suspension, plus invalidating clearance attempts while keeping restrictions |
| `open` | `dismissed` | `platform_dismiss_suspension_request(token, request_id)` by a verified platform admin. It records the platform admin and the outcome; no free text |
| `open` | `cancelled` | `admin_cancel_company_suspension_request(request_id)` by the requester, or by another member of the target's restricted set. **Never by the target** |

No other transitions exist.

**Re-check before actioning.** Under the company lock, `platform_action_suspension_request` re-checks:

- the requester is still active and restricted for the target;
- `has_eligible_containment_approver` is still false;
- the company is not already suspended.

If the request no longer qualifies, it becomes `dismissed`, with system outcome `no_longer_eligible`, and nothing is suspended.

**What the platform sees.** `platform_list_suspension_requests` returns only the company ID and name, the reason code, the request time and the status.

**Decisions are serialized.** Every decision function (action, dismiss, cancel):

- locks the company row, then the request row;
- re-checks `status = 'open'`.

A losing concurrent or repeated call changes nothing, writes no second audit entry or notification, and returns a generic "already decided" result.

**Request rows are immutable.** `id`, `tenant_id`, `requested_by`, `target_user_id`, `reason_code` and `created_at` never change; a trigger enforces this. `status`, `decided_at` and `decided_by_platform_user` are written only by an allowed transition.

**The target is excluded.** The target is never notified of the request, never sees it in any tenant listing, and cannot cancel it.

**Notifications.** Every active admin-equivalent user **except the target** is notified when a request is filed. Notification payloads name the company and the reason code only. Error messages are generic.

**Limits.** The one-open-request rule is enforced, plus the D7 API limits. No other numeric limit is invented.

**Company suspension (owner decision, 2026-12-07).** `platform_suspend_tenant`, in the same transaction:

- invalidates every `pending` clearance attempt in the company;
- invalidates their email tokens;
- audits the company ID, the affected attempt IDs, the time and the outcome, with no tokens.

`platform_suspend_tenant` and `platform_reactivate_tenant` take the company lock in the same mode as every other function (`FOR NO KEY UPDATE`). Every clearance function checks that the company is `active` under the company lock at each finalization point. Suspension and clearance therefore cannot race: whichever commits first wins, and the other re-checks.

Restrictions are never cleared, moved or weakened by suspension or reactivation. Reactivation restores nothing. The user restarts from Step A, and no evidence, token or approval from an invalidated attempt is ever reused. Affected users and admins are notified that clearance must restart after reactivation.

**Second-admin bootstrap during suspension (owner decision, 2026-12-07).**

A second-admin request (11.11) that was `open` **before** the suspension may be fulfilled by a verified platform admin while the company is suspended:

- the 11.11 rules apply exactly: default `org_admin`, fixed recipient, token only in the encrypted outbox, dedicated authorization record;
- eligibility is re-checked at fulfilment, under the company lock.

During suspension:

- no new second-admin request can be created;
- invitation acceptance and account activation are refused while the company is suspended.

**Containment routes when every legitimate admin is restricted (final review, owner decision 2026-12-07).** A restriction bars actions only on the restricted user. It never bars inviting or approving a new admin, so a route always exists:

- **Two or more legitimate admin-equivalent users, all restricted for the target.** One invites a new person with `org_admin`. That grant needs approval (11.12 trigger A), and another legitimate admin approves it, because neither the invitee nor the grant concerns the target. Once accepted, the new admin is outside the target's restricted set and can disable the target directly.
- **Exactly one legitimate admin-equivalent user.** That admin uses the second-admin bootstrap (11.11). If the target is admin-equivalent too, the admin revokes the target's roles first, as described below.

Second-admin eligibility is **not** extended. Extending it would let one restricted admin add an admin through the platform without the other admin's approval (the owner withdrew that extension).

**When the hostile user is admin-equivalent.** The company then has two admin-equivalent users, so a second-admin request cannot be filed. The restricted admin first revokes the hostile user's roles, which is immediate and allowed under D-3 because the requester remains an admin. The requester is then the only admin-equivalent user and can file the second-admin request (11.11), then the suspension request.

After reactivation, acceptance re-checks eligibility again (11.11). The new admin is outside the target's restricted set, so they can then disable the hostile user through the normal tenant process.

The bootstrap clears no recovery restriction and removes no audit history. The platform still never disables or modifies tenant users itself (D2 boundary unchanged).

**Clearance-window stability.** When a clearance attempt is created, its qualifying session gets a clearance window. The window ends at the earlier of the session's absolute expiry and the attempt creation time plus `email_verification_seconds`. Later changes to organization session settings do not shorten that session's expiry during the window, so a settings change cannot be used to kill the attempt.

**Reauth details.**

- A TOTP code used in the final-step `reauth` must have a time step greater than the step used in Step A, under the `last_totp_step` rule (11.6), so one code cannot serve twice.
- Users with no password, who sign in with Google only, complete the `reauth` with TOTP. A `reauth` with `amr` `password` is refused for a user who has no password credential.

**Re-authentication for the final step.** `app_confirm_email(token, reauth_assertion)` and `app_confirm_email_change(token, reauth_assertion)` also require a fresh `reauth` assertion (9.2) whose `ctx` is the qualifying session. It must be one of:

- `amr` `totp`, with `cv` equal to the factor's current `confirmed_epoch` and at or below the baseline;
- `amr` `password`, with `cv` equal to the current `set_epoch` and at or below the baseline.

Someone who only stole the session cookie therefore cannot complete clearance.

**One attempt at a time.** At most one `pending` clearance attempt exists per user. A new Step A invalidates the previous attempt.

**Self-service email change exists only here.** `app_request_email_change` and `app_confirm_email_change` work only for a `pending` attempt, from its qualifying session. Outside clearance there is no self-service email change, and email changes for protected users go only through 11.13.

**Comparing addresses.** All address comparisons use `lower(btrim(email))`, the same rule as the unique index `users_email_key`. This covers account uniqueness, the "differs from every recovery-set address" rule and confirmation. Free-text aliases, such as plus-addressing or dots, are distinct addresses, exactly as account uniqueness treats them. When the change is confirmed, the new address is checked again under the lock, and a taken address returns the generic error.

**Atomic clearance.** The final function in Step B does all of this in one transaction, under the company lock:

1. **Checks:**
   - the attempt is `pending`;
   - its session is still valid, unrevoked and the same session;
   - the active restriction set still equals `restriction_ids`, so a new recovery since then has invalidated the attempt;
   - `credential_epoch` is unchanged since the attempt;
   - the token is unused, unexpired, and bound to this attempt and this address.
2. **Clears every active restriction row,** with `cleared_by_auth_event_id` and the new `cleared_by_email_event_id`.
3. **Records the email verification event:** the address, whether it was a replacement, the previous email-change history and the time.
4. **Invalidates** every other outstanding email or clearance token for the user.

Any check that fails leaves the restrictions in place, marks the attempt `invalidated`, and is audited.

**Password reset while protected.** While a user has active restrictions and their current email was set by a recovery, `auth_request_password_reset` sends nothing and returns the usual generic response.

Without this rule, the recoverer, who controls that address, could reset the password. That would raise `set_epoch` above the baseline and block clearance for good.

The real user can still sign in with their pre-baseline password or Google link, plus TOTP, and then replace the email in Step B.

**Never satisfy either step:**

- existing sessions and their touch, rotation or refresh;
- trusted devices;
- recovery codes;
- invitation acceptance;
- password reset completion;
- administrator-assisted resets or email changes;
- any credential whose epoch is above the baseline.

**Documented consequences.**

- The grant-approval digest includes `credential_epoch`, so a target's own credential change also invalidates pending grant approvals for them. This is self-inflicted and harmless.
- A target who re-enrols TOTP themselves while restricted stays restricted, because their new factor is newer than the baseline. There is no override.
- If no recovery changed the email, password reset still works. A target who resets their own password while restricted raises `set_epoch` above the baseline. They then stay restricted unless they sign in with Google plus a pre-baseline factor.
- Outsider-caused lockouts (R-DB10-4) can delay Step A. That affects availability only.
- A real user who is socially engineered into choosing an address the recoverer controls defeats Step B. The design cannot prevent this; it is recorded in the threat model.

**No usable baseline credentials.** If the target no longer holds a password or Google link and a TOTP factor that both satisfy the baseline, the restrictions remain. That happens, for example, after an authenticator reset, or when the target never enrolled. There is no expiry, no transfer and no administrative override. Any future process for this case must be designed separately and approved by the owner.

**Pending requests** protect their target only while open, and never set `recovery_protected` or alter restrictions (11.16 A).

**Approval data.** Request listings and approval functions return the target's recovery history and current restricted set:

- each action's actor, action, time and outcome;
- whether each restriction is active.

Prompt 07 shows this to approvers. Cleared rows stay as audit history.

**Bootstrap.**

- A second-admin recipient (11.11) has no history.
- First-admin re-issue (11.10) is not a recovery action.
- Neither path clears or bypasses restrictions.

### 11.18 Smaller v9 review fixes

- **No user deletion.** No runtime role can delete a `users` row (section 8). Emails are unique across the platform, so an account cannot be recreated to reset `recovery_protected` or escape its `recovery_restrictions` rows. A future deletion or anonymisation feature, blocked on the retention decision D12, must:
  - require an approved `clear_protection` first;
  - keep the audit trail.
- **Exact digest inputs** (11.16 E):

  | Digest | Inputs, in order |
  | --- | --- |
  | 11.13 target digest | Version byte; effective triples; status; lowercase email; authenticator state and factor ID; Google issuer and subject; `locked_until`; `recovery_protected`; the active restricted set (sorted actor IDs) and its `baseline_epoch`; `credential_epoch` |
  | Grant-approval account digest | Version byte; status; lowercase email; authenticator state and factor ID; Google issuer and subject; the active restricted set (sorted actor IDs); `credential_epoch` |

  Failure counters are deliberately excluded: they change with every failed sign-in, restore no access, and an outsider can change them. Shared test vectors change each included field one at a time, and check that changes to excluded fields leave the digest unchanged.
- **R-DEL-1 is stated once,** in 11.7. 11.12 J, ADR-008 and SECURITY_FINDINGS refer to it.

### 11.19 Gate 1 corrections (owner decisions, 2026-12-07)

The Gate 1 reviews of migration 00008 reproduced two gaps that the frozen design itself left open. The owner approved these narrow corrections. They are implemented in 00008, section 11b, and they override sections 8 and 11.1 where those differ.

**G1-1 Employee records.** The design kept `acube_app`'s `INSERT` and `DELETE` on `employees` (section 8). That let an ordinary employee do three things:

- create an employee linked to an active administrator's account;
- change an employee ID by deleting the row and inserting it again;
- insert codes carrying another company's prefix, which blocked that company's own issuance.

The correction:

- `acube_app` has no `INSERT` or `DELETE` on `employees`, no `INSERT` or `UPDATE` on `employee_id_sequences`, and no `UPDATE` on `employees.id`, `tenant_id`, `employee_code` or `user_id`.
- **`app_create_employee(first_name, middle_name, last_name, preferred_name, work_email, mobile_phone, birth_date, joining_date, status, branch_id, department_id, designation_id, reporting_manager_id) returns (employee_id, employee_code)`** is the only creation path. It is granted to `acube_app`, implements the contract operation `createEmployee`, and:
  - needs a binding;
  - needs `employees.records.manage` through `current_user_has_permission`, which in 00008 applies the 11.5 two-step rule: a privileged user holds no permission until the session is two-step verified;
  - needs that permission through a grant that covers the position's branch, either `all_branches` or a `user_role_branches` row of that same grant (the contract scopes `branch` and `all`);
  - accepts only `probation` or `active` as the initial status (contract `EmployeeCreate`);
  - takes the company from the binding and has no account, code, row-ID or company input;
  - issues the ID with `next_employee_code()`;
  - creates the first position from the joining date;
  - writes `employee.created`.

  Foreign keys keep the branch, department, designation and reporting manager inside the company. A refused call consumes no number.
- `next_employee_code()` becomes owner-only, with a pinned search path. IDs are issued only inside `app_create_employee`, so they are never reused.
- Trigger `guard_employee_identity` fires on every insert and update, after every other `BEFORE` trigger. It applies to every role, including the owner; a superuser can disable triggers, so it is no defence against one:
  - an employee's `id`, `tenant_id` and `employee_code` never change after creation;
  - an inserted `employee_code` must begin with the row's own company prefix followed by a hyphen.
- Account links remain only through `admin_link_employee_user` (00009).
- Later edits and position changes are covered by G1R-F1 below; new positions and new employees need an active branch (G1R-F6).

**G1R-F1 Employee edits and position changes.** After G1-1, `acube_app` could still update the ordinary columns of `employees` and write `employee_positions` directly (section 8, R-DB10-2). Any employee could mark a colleague exited, rename them or move them to another branch, which made the creation-time branch check pointless. The correction, which overrides section 8 and R-DB10-2 for these two tables:

- `acube_app` holds no `INSERT`, `UPDATE`, `DELETE` or `TRUNCATE` on `employees` or `employee_positions`. It keeps `SELECT`, under the tenant policy.
- The shared check **`records_manage_covers(branch_id)`** (internal, owner-only) is used by creation, editing and position changes. It is true when `current_user_has_permission('employees.records.manage')` holds, which includes the 11.5 two-step rule, and a grant carrying that permission covers the branch: `all_branches`, or a `user_role_branches` row of that same grant. An employee without a current position is covered only by an all-branches grant.
- **`app_update_employee(employee_id, expected_updated_at, first_name, middle_name, last_name, preferred_name, work_email, mobile_phone, birth_date, joining_date) returns setof employees`** implements `updateEmployee`. It:
  - takes exactly the eight fields of `EmployeePatch` (the application merges the PATCH body into the record it read);
  - needs a binding and the permission before it locks anything, then locks the employee row (`FOR NO KEY UPDATE`) in the bound company, and checks the scope against the branch of the position in effect on the company's business date (see "Edit scope follows the effective position" below);
  - compares `expected_updated_at` with the row's `updated_at`, which is the `If-Match` version. A different or missing value raises SQLSTATE `ACB06`, which maps to `412`;
  - cannot change status, exit date, account link, employee ID, row ID or company. Status changes arrive with the onboarding and exit slices, so no exit rule is added here;
  - writes `employee.updated` with the names of the changed fields, not their values.
- **`app_change_employee_position(employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id) returns setof employee_positions`** implements `changeEmployeePosition`. It:
  - needs a binding and the permission, then locks the employee row, so concurrent changes for one employee run one after another;
  - needs the scope to cover the branch in effect on the company's business date, the branch of the open-ended position it closes when that is a scheduled position elsewhere, and the new branch;
  - needs the new branch to be active (G1R-F6);
  - needs the new position to start after the current one. The current position then ends at the new start date (`effective_to` is exclusive, so it ends the day before). Earlier history is never rewritten;
  - relies on the composite foreign keys to keep the branch, department, designation and reporting manager in the employee's company;
  - writes `employee.position_changed` with the new position's ID and start date.
- No function edits or deletes an existing position. The contract has no such operation, and the history is kept.
- Contract dates are calendar dates (`format: date`). Creation, editing and position changes refuse `infinity` and `-infinity` with `22023`.
- **Deferred (owner decision 3, final branch correction):** a scheduled change cannot be cancelled or corrected, because the contract has no operation for it. Prompt 06 adds no cancellation or correction function and no direct-write workaround; the history is kept. A future contract operation and its business rule are required.
- **Deferred to the HR phase (owner decision 4; no rule invented):** joining date against position dates, changes for exited employees, and the status of departments, designations and reporting managers are not checked.

**Edit scope follows the effective position (owner decision 2, final branch correction).**

- The company's business date is `app.company_today(tenant)`: the current date in the company's time zone, `tenants.timezone`, as the contract's business-date rule requires (`docs/api/README.md`: business dates are in the organization's time zone). An unknown time zone raises an error, so no check falls back to another calendar.
- The position in effect is the one with `effective_from <= business date` and `effective_to` absent or after it (`effective_to` is exclusive).
- `app_update_employee` checks the scope against that position's branch. A future scheduled transfer gives the destination branch's HR no edit authority before its effective date; from that date the scope follows the new position, and the previous branch's HR loses it.
- `app_change_employee_position` needs the scope to cover the effective branch, the open-ended position's branch when it is a scheduled one elsewhere, and the new branch. The initiator stays authorized for both the current and the destination branch, and a branch-limited HR user cannot change a position already scheduled into a branch outside their scope.
- **Limit (Codex review, Low; independent review F5):** `tenants.timezone` is checked only for being non-empty (00002). PostgreSQL also accepts POSIX offsets such as `+14` or `UTC+14` with the opposite sign to the usual reading, which would move the business date by up to two days. No runtime role can insert or update it, and tenant creation uses the column default, so only the owner or a migration can store an unknown zone. If one were stored, employee edits and position changes for that company would fail closed until it is corrected. Validating the zone on write belongs with the first operation that lets anyone change it (organization settings).
- **Consequence:** an employee whose first position starts in the future (a future joiner) has no position in effect yet, so only an all-branches grant covers them until the joining date (the same rule as an employee without a position).

**R3-F1 Branch changes and Gate 1 F3 branch creation (owner decisions, 2026-12-07).** Override section 8 and R-DB10-2 for `branches` only.

- `acube_app` holds no `INSERT`, `UPDATE`, `DELETE` or `TRUNCATE` on `branches`. `SELECT` stays under the tenant policy.
- Every direct write path is refused: `INSERT`, `UPDATE`, `MERGE` (insert, update and delete actions), writable CTEs, `INSERT … ON CONFLICT DO UPDATE`, `COPY … FROM`, `DELETE` and `TRUNCATE` (`db/tests/15`, `db/tests/two-connection.sh`, `db/security/attack-gate1.sql`).
- Both functions check the scope through the internal `structure_manage_all()`: `organization.structure.manage` through the shared check, which applies the 11.5 two-step rule, held through an all-branches grant.
- **`app_create_branch(code, name, city, state) returns setof branches`** implements `createBranch` (Gate 1 F3). It:
  - takes only the `BranchCreate` fields. The company comes from the binding; there is no company, status, actor, time or audit input;
  - refuses a code outside the contract pattern with `22023`; a code already used in the company fails the unique key with `23505` (the contract's `409`). Under concurrency the unique key makes the second creation wait for the first and then fail, so exactly one branch is created (`db/tests/two-connection.sh`);
  - refuses a name over the contract's 200 characters with `22023`, as `app_update_branch` does (the 00003 constraint measures the trimmed name; independent review L3);
  - always starts the branch active (the column default);
  - writes `branch.created` (reserved) through `write_audit`, with the bound actor, the session address (G1-6) and empty details.
- **`app_update_branch(branch_id, expected_updated_at, name, city, state, status) returns setof branches`** implements `updateBranch`. It:
  - needs a binding and `organization.structure.manage` through the shared check, which applies the 11.5 two-step rule, held through an all-branches grant. The contract's only scope for this permission is `all`, so a grant limited to branches gives no authority, not even over the branch it names (independent review F1);
  - finds and locks the branch (`FOR NO KEY UPDATE`) in the bound company only. An absent branch and another company's branch fail like a refusal (`ACB04`);
  - compares `expected_updated_at` with `updated_at`, the `If-Match` version (`ACB06`, `412`);
  - takes the name, city, state and status after the application merges the `BranchPatch` body. The code cannot change;
  - allows only the contract's status values, `active` and `inactive`, in either direction (`22023` otherwise). Deactivation keeps every position, as the contract says;
  - writes `branch.updated` through the owner-only `write_audit`, with the bound actor, the session address (G1-6) and the changed field names, plus `status_from` and `status_to` when the status changes. The application supplies neither actor nor metadata.
- **Concurrency:** the branch row lock conflicts with the `FOR SHARE` lock that `require_active_branch` takes. A closure and an employee creation or position change in that branch run one after the other, and the later one sees the result (`db/tests/two-connection.sh`, closures through `app_update_branch`). Two updates with the same version: one succeeds, the other is stale.
- Every call writes `branch.updated` and advances the version, even when nothing changed (`fields` is then empty).
- **Still open (R-DB10-2, not resolved or accepted):** departments, designations, holiday calendars, clients, projects and the other business tables keep `acube_app`'s direct writes.
- Independent review F3 (any bound user could create a branch that could then never be deleted) is closed by `app_create_branch`.
- Constraint errors (`23505`, `23514`) carry the failing row in `DETAIL`, always the caller's own company. The API layer must map them to problem responses without forwarding `DETAIL` (independent review I1).
  - `updated_at`, the `If-Match` version, is the transaction start time. A stale check fails to detect a change only when two transactions start in the same microsecond.
- Absent targets, other companies' employees and refused permissions all fail identically with `ACB04`.
- Neither function builds SQL at run time or takes JSON input.

**G1R-F6 Inactive branches (owner rule, 2026-12-07).**

- New employees and new positions may only be placed in an active branch. Internal function `require_active_branch` reads the branch status in the database and share-locks the branch row. A concurrent closure therefore either waits for the creating transaction or is seen by it; the frontend never supplies the status.
- Existing positions may keep referring to a branch that later becomes inactive. Closing a branch does not delete, move or rewrite any position. An employee whose current position is in a closed branch can still be edited and moved out.
- A branch outside the company fails the composite foreign key (`23503`).
- Branch status changes only through `app_update_branch` (R3-F1 below). The same direct-write exposure stays open for departments, designations and the other business tables (R-DB10-2).

**G1-6 Audit metadata.**

- `acube_app` may insert only the payload columns of `audit_events`: `tenant_id`, `actor_type`, `actor_user_id`, `action`, `entity_type`, `entity_id`, `request_id` and `details`. The database sets `id` and `occurred_at` from their defaults.
- In a bound transaction, trigger `audit_bound_context` records the bound session's sign-in address (`sessions.ip`) as `ip`. That address is written only by `acube_auth` at sign-in. This holds for events written directly and for events written by definer functions.
- The 11.6 `audit_actor` policy still requires the actor to be the bound user.
- `acube_app` cannot update or delete audit rows, and the append-only trigger also stops the owner.
- No runtime role holds a generic audit-writing function. `write_audit` stays owner-only.
- **Limits:**
  - `request_id` remains an application-supplied correlation value, not security attribution.
  - Capturing the address of each individual request needs the trusted-proxy handling of Prompt 07 (D7).
  - Unbound writers, which are owner jobs and the `acube_auth` flows, are unchanged.

**G1R-F5 Reserved audit event names.**

- The event names that database functions write are reserved for them. They are listed in `app.database_audit_actions` (18 names, contract spelling since the final branch correction): `auth.identity_linked`, `auth.invitation_accepted`, `auth.oidc_sign_in_failed`, `auth.password_changed`, `auth.password_reset_completed`, `auth.password_reset_requested`, `auth.recovery_code_used`, `auth.recovery_codes_regenerated`, `auth.sign_in_failed`, `auth.totp_enabled`, `auth.totp_removed`, `auth.two_step_failed`, `branch.created`, `branch.updated`, `employee.created`, `employee.position_changed`, `employee.updated` and `user.sessions_revoked`.
- The restrictive policy `audit_reserved_actions` refuses any `acube_app` insert into `audit_events` that uses a reserved name. Definer functions run as the owner, so the policy does not apply to them.
- `acube_app` may read the list, because the policy reads it as `acube_app`. No runtime role may change it.
- `db/tests/16` fails if any database function writes a name that is not listed.

**Exact application event names (owner decision 5, final branch correction).**

- `acube_app` may write only the names in `app.application_audit_actions`: the contract's `x-acube-audit` tenant names (excluding `none`, the `platform.*` names and the reserved names), exactly as spelled, 36 names. Names a database function writes move to the reserved list under this same rule: `branch.created` and the four unauthenticated events left the allowlist when their database writers were added (Gate 1 F2 and F3). The restrictive policy `audit_application_actions` refuses every other name; lookalikes (`employee.updated_`), unknown names, old database names, platform names and any case or spacing variant are refused with `42501`. The 00007 action format also refuses case and spacing variants for every writer (`23514`).
- Database writers were renamed to the contract names, with `user.sessions_revoked` canonical: `auth.totp_confirmed` → `auth.totp_enabled`, `auth.google_linked` → `auth.identity_linked`, `auth.password_reset` → `auth.password_reset_completed`, `users.sessions_revoked` → `user.sessions_revoked`; on the platform log `platform.sign_in` → `platform.sign_in_succeeded`, `platform.sign_out` → `platform.signed_out`, `platform.totp_enrolment_confirmed` → `platform.totp_enabled`, `platform.two_step_completed` → `platform.two_step_succeeded`. No new names were created.
- `auth.recovery_code_used` and `platform.recovery_code_used` have no contract operation; they remain documented database-only names (reserved, never allowlisted).
- `db/scripts/check-audit-actions.mjs` fails if the two lists overlap, miss a contract tenant name, allow a name the contract lacks, reserve an unknown name, or if a database writer uses an unreserved or non-contract name.
- Actor and metadata protections are unchanged: the `audit_actor` policy, the column-limited insert and the `audit_bound_context` trigger (G1-6).
- Only `app.write_audit` inserts into `audit_events` itself; both `db/tests/16` and the check script fail if any other function does, so no database-written name bypasses the reserved list (independent review F4).
- **Limits:**
  - A contract change to `x-acube-audit` names needs a matching migration, and the check script fails until it exists. The static checks run by hand; the repository has no CI that runs them yet.
  - Independent review F2 (no role could write the unauthenticated failure events) is closed by the Gate 1 F2 decision below.

**Unauthenticated authentication events (owner decision, Gate 1 F2, 2026-12-07).**

- An unauthenticated request is recorded explicitly: `actor_type = 'unauthenticated'` and `actor_user_id` absent. It never impersonates a signed-in user or the system. The existing column `actor_user_id` plays the role of the decision's `actor_id`; no column is renamed.
- **Permitted events (exactly four, the contract's names):** `auth.sign_in_failed`, `auth.two_step_failed`, `auth.oidc_sign_in_failed` and `auth.password_reset_requested`. Table constraint `audit_events_unauthenticated_actions` makes the unauthenticated actor and these four names go together: no other event may use that actor, and these four may use no other actor. `actor_type` now also accepts `unauthenticated`; a `user` actor still needs its user.
- All four are reserved names: only database functions write them, through the owner-only `write_unauthenticated_audit`. The application gains no audit privilege, `acube_auth` still holds no audit insert, and authenticated application events still need the bound session's user (`audit_actor`).
- **Writers:**
  - `auth_record_sign_in_failure(user_id, request_id)` (signIn) records `auth.sign_in_failed`, then counts the failure as before;
  - `auth_record_two_step_failure(challenge_token, request_id)` (verifyTwoStep) records `auth.two_step_failed` for a valid challenge;
  - `auth_record_unauthenticated_event(action, user_id, request_id)` (`acube_auth` only) records `auth.oidc_sign_in_failed` or `auth.password_reset_requested`, the two events whose flows run outside the database in 00008. Any other name raises `22023` before anything is written.
- **Company and entity:** the event goes to the targeted account's company, taken from the account row, never from the caller. The entity is that account's internal ID. The audit log requires a company (`tenant_id` is mandatory), so an attempt against an unknown account, or a Google failure with no matched account, is not recorded.
- **Account existence:** every writer returns the same empty result whether or not the account exists, and sign-in responses are unchanged. The events are visible only to the company's audit readers, never to the requester.
- **No secrets or raw identifiers:** `details` is always empty, and the writers store only the account ID, the event name and the correlation value.
- **Correlation:** `request_id` is the server-generated request ID (the contract's `RequestId`; client values are not accepted). Constraint `audit_events_request_id_opaque` limits it, for every writer, to 1–100 letters, digits, `_` and `-` (UUIDs and ULIDs fit), so an email, spaces, punctuation or control characters cannot be stored there. The unauthenticated writer drops a non-conforming value rather than failing, so it can never make the failure recording (and the lockout counter) fail. **Limit:** the database cannot tell an opaque ID from a secret of the same shape (a hex token, for example); callers must pass only the server's request ID (Codex review; independent review L1).
- **IP attribution:** none. Unbound requests have no trusted address source before Prompt 07's trusted-proxy handling (D7), so `ip` stays empty.
- `id` and `occurred_at` remain database-generated.
- **Limits:**
  - Attempts against unknown accounts leave no audit trace. Detecting them needs the Prompt 07 rate limiting and monitoring (D7).
  - Recovery-code failures during two-step sign-in still count towards the authenticator lockout but write no event: the contract defines no event for them.
  - Which reset requests are recorded (for example, for disabled accounts) is left to the reset-request flow of 00009 and Prompt 07; the function records any account in the company.
  - `acube_auth` may record these events for any existing account, the same trust it already holds to count sign-in failures for any account.
  - A call for an unknown account returns about 0.1 ms sooner than for a known one (independent review L2). The request flow (Prompt 07) must not let this reach the response, for example by answering before the recording or recording off the response path.
  - Database-written events carry no `request_id` (independent review F6).

**`occurred_at` (owner accepted, 2026-12-07).** `occurred_at` is the start time of the database transaction (`now()`). Inside a long transaction it is not the exact moment an individual event happened. The implementation is unchanged in Gate 1; `db/tests/14` pins this behaviour.

**Recovery codes (approved format).**

- Each generation issues 10 codes of 16 lowercase hexadecimal characters: 64 bits from `ext.gen_random_bytes(8)`, which is pgcrypto's cryptographically secure generator.
- Only SHA-256 hashes are stored.
- Each code works once, and a used code cannot be marked unused.
- Regenerating deletes every previous code.
- Plaintext is returned once, to the enrolling or regenerating session, and is never stored, logged or audited.
- The recovery path keeps the Step A credential-version check and the authenticator lockout (11.17).
- **Limit:** an attacker who obtains the stored hashes faces about 2^64 work per code offline, because the hash is unsalted. The value is acceptable for the approved format. A keyed hash would need a server secret, which is out of scope. The mechanism is unchanged by the final corrections.

## 12. Schema additions in 00008

- **New tables:**
  - `two_step_challenges` and `platform_recovery_codes`;
  - `role_grant_requests`, `role_change_requests`, `account_action_requests`, `second_admin_requests`, `recovery_restrictions`, `authentication_events`, `clearance_attempts`, `email_verification_tokens` (hashed, single use) and `company_suspension_requests`;
  - in schema `app`: `default_roles`, `default_role_permissions`, `bootstrap_authorizations`, `auth_email_outbox`;
  - in schema `app`: `tenant_bindings`, `assertion_keys`, `consumed_assertions`, `security_parameters`, `permission_codes`.
- **New columns:**
  - failed-code counters on `mfa_totp_factors`;
  - `roles.requires_two_step`;
  - lockout, authenticator-confirmation and two-step counters on `platform_users`;
  - `invitation_token_ciphertext` on `oidc_sign_in_flows`;
  - on `role_permissions`: `grant_kind` and `scope`;
  - on `user_roles`: `granted_by`, `granted_at`, `approved_by`, `approved_role_version`, `provenance`;
  - `roles.permission_version`;
  - on `users`: `recovery_protected`, `credential_epoch`;
  - `password_credentials.set_epoch`, `mfa_totp_factors.confirmed_epoch`, `external_identities.linked_epoch`;
  - on `two_step_challenges`: `sign_in_assertion_id`, `sign_in_amr`, `sign_in_cv`;
  - on `recovery_restrictions`: `cleared_by_email_event_id`;
  - `tenants.first_admin_user_id`, `tenants.first_admin_email` and `tenants.first_admin_last_reissued_at`;
  - on `app.permission_codes`: `sensitive` and `delegation_policy`.
- **Constraints:** the D6 constraints on `organization_settings`.
- **Extension:** schema `ext` with `pgcrypto`.

## 13. Background jobs (requirements now, built in Prompt 09)

A job never takes its tenant from its arguments alone. Before any worker exists:

- **Job tokens:** high-entropy, tied to one job and one purpose, short-lived, and checked atomically.
- **Worker role:** a separate role, absent from the app, auth and platform grants.
- **Tests:** replay, queue access, and tenant mismatch.

**Known limit:** the worker reads the whole queue. A compromised worker can therefore bind any tenant that has a pending job.

## 14. Tests, test-first

**Order of work:**

1. Write the attack tests against the current schema, and record that they **succeed**: the attack works today.
2. Write the migration.
3. Run the same tests again. They now prove that each attack **fails**. Positive tests alongside them prove that legitimate self-service and authorized administration still work.

**Files:**

- new: `07_tenant_binding.sql`, `08_credential_protection.sql`, `09_auth_functions.sql`, `10_platform_functions.sql`;
- catalog rules in `01_schema_rules.sql`;
- two-connection cases in `db/scripts/test.sh`;
- the existing files, rewritten to one transaction per company.

| #   | Claim                                              | Adversarial cases                                                                                                                                                                                                                                                                                                                                                                      | Positive cases                                                                                    |
| --- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| P1  | Context cannot be set directly                     | `set_config` and `SET app.tenant_id`; writes to `app.tenant_bindings` as each role                                                                                                                                                                                                                                                                                                     | —                                                                                                 |
| P2  | Bad tokens bind nothing                            | Invalid; idle-expired; absolute-expired; revoked; suspended company; disabled user                                                                                                                                                                                                                                                                                                     | A valid session binds                                                                             |
| P3  | Own company and user only                          | —                                                                                                                                                                                                                                                                                                                                                                                      | Bound values equal the fixture's                                                                  |
| P4  | No rebinding                                       | Second bind; bind after a write; after `ROLLBACK TO SAVEPOINT`; inside an exception block; through a cursor; through a prepared statement                                                                                                                                                                                                                                              | —                                                                                                 |
| P5  | Cross-company access denied                        | Read, insert, update and delete; moving a row to another company                                                                                                                                                                                                                                                                                                                       | Reads and writes in the own company                                                               |
| P6  | A single injected statement cannot switch company  | `set_config` inside a `SELECT`; writable CTE on the binding table; a stored hash used as a token; a forged assertion                                                                                                                                                                                                                                                                   | —                                                                                                 |
| P7  | Assertions                                         | Wrong key; each claim altered; unknown key; retired key refused (`verify_only` accepted); expired; lifetime too long; `iat` in the future; wrong purpose, `amr`, `ctx` or `sub`; replay; concurrent replay (two connections); reuse for another purpose; reading the keys as each role                                                                                                | A valid assertion is accepted once                                                                |
| P8  | Pool reuse                                         | A second transaction after `COMMIT` and after `ROLLBACK`; a stale row with matching pid and xid but a different postmaster start time                                                                                                                                                                                                                                                  | —                                                                                                 |
| P9  | No context, no access                              | Each role, unbound                                                                                                                                                                                                                                                                                                                                                                     | —                                                                                                 |
| P10 | Rollback leaves nothing                            | Bind, then roll back; assertion consumption rolled back                                                                                                                                                                                                                                                                                                                                | —                                                                                                 |
| P11 | Catalog                                            | The function list equals section 11 exactly (name, arguments, owner, definer, `search_path` ending in `pg_temp`, grantees); no `PUBLIC` execute; no runtime role ownership, membership, `BYPASSRLS`, `CREATE` or `TEMPORARY`; a new function and a new table get no privileges; table privileges equal section 8                                                                      | —                                                                                                 |
| P12 | No shadowing by temporary tables                   | Create shadowing tables, then call each definer function                                                                                                                                                                                                                                                                                                                               | —                                                                                                 |
| P13 | Parallel query                                     | `debug_parallel_query = on`                                                                                                                                                                                                                                                                                                                                                            | —                                                                                                 |
| P14 | `acube_app` cannot change other users' credentials | Repoint a session to the admin; set `mfa_verified_at`; set another session's token hash; replace the admin's password hash; plant a reset token; insert, extend or repoint a trusted device; clear or confirm an authenticator; mark a recovery code unused; link Google to the admin; change the admin's email or status; grant oneself a role; insert audit as another actor        | Self-service: rotate, sign out, change password, enrol and confirm, remove, regenerate, forget a device, link Google |
| P15 | Admin functions check permissions in the database  | Each admin function without the permission; a target in another company; re-inviting an active user; a caller-supplied tenant is ignored                                                                                                                                                                                                                                               | Each admin function with the permission                                                           |
| P16 | Two-step cannot be skipped through `acube_auth`    | An enrolled user without a trusted device gets a challenge, never a session; foreign, revoked, expired or other-user trusted devices; completion with another challenge's assertion, or with an expired, consumed or locked challenge; recovery-code brute force locks; a recovery code reused; `keep_signed_in` for a privileged user                                               | Each flow succeeds with valid inputs                                                              |
| P17 | Invitations and resets                             | An invitation for an active user; an invitation for a user with a confirmed authenticator; Google acceptance with an assertion for another user or identity; reset revokes sessions and devices; password change revokes them too                                                                                                                                                      | Acceptance with a password and with Google; reset                                                 |
| P18 | Platform                                           | Every function with no session, and with unverified, revoked, expired or disabled-admin sessions; forging a verified session (no table privileges); tenant role grants with unknown or `platform.*` codes; audit written                                                                                                                                                               | Sign-in, enrol, verify, recover, create, suspend, reactivate                                      |
| P19 | Concurrency                                        | Two connections consume one assertion; two connections complete one challenge                                                                                                                                                                                                                                                                                                         | 100 parallel employee codes (existing test)                                                       |
| P21 | Delegation (section 11.5) | Self-grant; self-revoke; a role with one code the assigner cannot assign (whole assignment refused); bulk assignment with one bad role; `may_assign` used to read data or call a `use`-checked function; invitation accepted after the granter lost `may_assign`, was disabled or lost `access.roles.assign`; removing or disabling the last admin-equivalent user; two concurrent demotions of the last two admins (two connections); a privileged user with an unverified session calling admin functions | An org_admin assigns hr, payroll and it_admin and still cannot read employees, bank accounts or salary data; delegation revoked takes effect; a new code added by a test migration is not assignable until its `may_assign` row is added |
| P22 | v4 review fixes (section 11.6) | Repointing `employees.user_id` and changing `employee_code`; linking an employee to an active account; change password or remove two-step without a `reauth` assertion, or with one for another session or user; TOTP step reuse; audit insert with null or another actor; platform enrolment without the enrolment token; `verify_assertion` and trigger functions called by runtime roles; invitation email probe returns a generic error | Each legitimate path succeeds |
| P23 | Sensitive approval (11.7) | Self-approval; approval by the target; approval by a non-admin-equivalent user or from an unverified session; each of the 8 sensitive codes in a custom role; a stale approval after the role changed (wrong `role_version`); a requester disabled or no longer entitled before approval; concurrent approval and revocation (two connections); an invited target accepting after the role changed or the approver lost rights; editing a role to add a sensitive code; a single-admin company's request stays pending | A role holding only `may_assign` for non-sensitive codes needs no approval; non-gated roles are granted immediately; approval by a second admin activates; revoking takes effect immediately without approval; a future code added without a `sensitive` value fails the check |
| P24 | Dominance (11.8) | A narrow assigner revokes an admin's role; a `users.manage` holder without dominance disables or signs out an admin; self-targeting | An admin acts on a narrower user; one admin disables another while a third remains |
| P25 | Branch scope (11.9) | A branch-limited assigner grants `all_branches`; an unauthorized branch; a bulk grant mixing allowed and disallowed branches; an invitation accepted after the assigner lost the branch; concurrent scope and role changes | A subset of authorized branches; all branches when authorized |
| P26 | Company creation and first admin (11.10) | Role input refused (no parameter); seeded set altered; re-issue when an admin is active, when the first admin accepted, for another user or email, too soon, concurrently; re-issue with an unverified or revoked platform session; the platform reads any tenant row; a token returned to the platform | Creation seeds exactly the default set; re-issue revokes the old invitation and creates one new one; audit in both logs; outbox entry |
| P27 | Second admin (11.11) | Request by a non-admin, or by a company with zero or two admin-equivalent users; a second open request; expired request; eligibility changed before fulfilment; duplicate or concurrent fulfilment; a platform admin with the requester's or recipient's email; at acceptance: requester disabled, another admin created, `org_admin` changed, request voided, platform admin disabled, authorization replayed; concurrent acceptance | Valid request, fulfilment and acceptance activate the second admin; audit and notifications are complete; a failed check leaves a pending request |
| P28 | v7 approval triggers and invitations (11.12) | Editing `it_admin` to become admin-equivalent; `users.manage` and `access.roles.assign` split across two roles; adding `may_assign` for a sensitive code; combining roles to reach admin-equivalence; custom-role and bulk changes; a role-change approver who holds the role; a stale `base_permission_version`; re-issuing an invitation to take an approved grant; changed recipient, set, branch scope or role after approval; reusing a bootstrap authorization from an earlier cycle; concurrent role edits and approval; a token returned by `admin_issue_invitation` | Non-gated changes apply at once; approved role changes apply and invalidate other requests; immediate revocation; repeated bootstrap after the second admin leaves, over several cycles, with different platform admins; one active request enforced; expiry |
| P29 | Account recovery approval (11.13) | Reactivating a former admin; an email change followed by a password reset; an authenticator reset; unlinking Google; the actor as approver; the target as approver; target rights changed after the request (digest mismatch); the approver losing admin-equivalence; concurrent recovery and role changes; a sole admin's recovery attempt; password reset for a disabled account; invitation re-issue for an active or disabled user | Unprotected targets are handled immediately; approved actions execute once; disabling, session revocation and role revocation stay immediate and are audited |
| P30 | Branch-aware state (11.14) | A branch-limited admin approving; a branch-limited admin counted for D-3; branch-limited bootstrap; widening a sensitive grant from one branch to all branches without approval; combining branch-limited grants to reach admin-equivalence; gaining all-branch scope for `users.manage` or `access.roles.assign` without approval; losing all-branch scope removes approval authority at once; mixed branch grants; a catalogue-removal migration that would create new admins | A branch-limited assigner grants within their branches; an all-branch admin approves |
| P31 | v9 recovery gaps (11.16) | Strip rights, change email or reset the authenticator, then restore rights (gated at recovery); a pending grant, then a recovery, then an approval (the request is invalidated, or refused on the account digest); an unprotected-path recovery racing a grant approval (two connections); two concurrent approvals of one request (one succeeds, the other fails with no side effects); `clear_protection` by the actor or the target; equivalent states give an equal digest, and every field change gives a different one; unlink after the Google identity changed; a disabled admin counted as the sole admin Also: the flag is set by the 00009 backfill, by bootstrap and acceptance grants, and by a catalogue reclassification; a pending request never sets it; `clear_protection` refused while protected; lockout changes do not cancel grant approvals | Unlock is immediate and audited; an approved `clear_protection` allows later immediate recovery |
| P32 | Cumulative recovery-actor restrictions (11.17, 11.18) | Two admins cooperating to transfer a restriction (the later recovery adds; the earlier actor stays restricted); the same actor recovering again (refused); a no-op recovery (refused); a restricted actor requesting or approving a recovery, a gated grant (including bulk, role edit and invitation) or `clear_protection`; administrator-assisted password and authenticator resets do not clear; a new credential or factor (epoch above the baseline) does not clear; a session touch or rotation, a trusted device, a recovery code, invitation acceptance or a password reset does not clear; a `cv` claim that does not match the stored epoch (refused); concurrent recovery, approval and sign-in (two connections); an overlapping credential change ordered by the company lock; baseline integrity (no update path to `baseline_epoch` or the epoch columns); a target without baseline credentials stays restricted; no deletion path; digest vectors per field | An unrestricted admin's recovery adds them to the set; a fresh password or Google sign-in plus TOTP with pre-baseline `cv` values clears all restrictions atomically and records an authentication event; the approver sees the history and the set; cleared rows are kept |
| P33 | Two-step clearance and v11 review fixes (11.17) | A fresh sign-in without email confirmation (restrictions stay); confirming a recovery-changed email (refused); an administrator-assisted email change used for Step B (refused); a replacement equal to a recovery-set address (refused); expired, replayed, invalid or other-attempt tokens; Step B from a session other than the qualifying one; a recovery or email change concurrent with clearance (two connections; the attempt is invalidated); a password reset requested while the email is recovery-controlled (nothing sent); a password reset between `auth_sign_in` and two-step completion (the challenge is invalidated); cross-challenge pairing; credential removal and re-addition (password, Google re-link on an old row, TOTP re-enrolment) gets a new epoch; an identical password write advances the epoch; an epoch decrease or reset refused; overflow fails closed; the company-first lock order in each credential function, with a deadlock test; clearance racing a new actor's recovery in both orders; lookups return epochs; MAC vector with `cv`; target re-enrolment leaves restrictions; a restricted recoverer's gated requests before and after clearance | Clearance with an unchanged email (confirmation) and with a replaced email (verified change) clears every restriction atomically, records both events and invalidates other tokens; notifications are sent |
| P34 | v13 (11.17) | A restricted actor disabling the target, revoking sessions or revoking trusted devices, directly, in bulk, through another function or through a job started for them; a sole restricted admin attempting them; clearance concurrent with revocation; Step B with a stolen session but no `reauth`, or with a `reauth` whose `cv` is above the baseline; self-service email change outside an attempt; a missing `email_verification_seconds`; two concurrent attempts (the second invalidates the first); an address taken between request and confirmation; a session rotation or password change between the steps (invalidated); a case-variant of a recovery-set address (refused); the full route with a recoverer-controlled email: reset sends nothing, Step A with a baseline password or Google plus TOTP, replacement, `reauth`, clearance; the restricted recoverer cannot invalidate the attempt by any means | Unrestricted admins disable and revoke immediately; refused attempts are audited and notified without tokens |
| P35 | v14 (11.17) | Containment of a hostile user by a restricted actor: self-execution refused; self-approval or target-as-approver refused; an approver in the restricted set refused; a request or execution while a clearance attempt is pending (refused); concurrent approval and clearance; no eligible approver (role revocation immediate; suspension request filed; no bypass); suspension during each clearance stage invalidates the attempt and its tokens; concurrent suspension and clearance; reactivation restores nothing; reuse of old evidence or tokens after reactivation refused; restrictions preserved; a settings change that shortens the session during an attempt (no effect within the window); reauth reusing the Step A TOTP step (refused); D-3 refusing an unrestricted admin's disable that would leave no admin; Codex v13: the `reauth` purpose accepted by the clearance functions | Approved containment executes atomically; unrestricted admins act immediately when D-3 holds; a Google-only user completes `reauth` with TOTP; fresh clearance after reactivation succeeds |
| P36 | v15 (11.17) | Suspension requests: an ineligible requester, an unrestricted admin, filing while an eligible second approver exists, a duplicate or concurrent open request, an invalid reason code, free text supplied in any parameter, target or requester data in the platform list, platform audit, notification payloads or errors, unauthorized platform review, an invalid lifecycle transition. Attempts: Step A cycling, window expiry and cancellation release the block; a direct disable by an unrestricted admin invalidates a pending attempt; D-3 for direct and approved containment and for role revocation; password `reauth` for a Google-only user (refused) | Actioning suspends the company and invalidates attempts while keeping restrictions; dismissal and cancellation recorded; notifications sent |
| P37 | v16 (11.17) | The target cancelling a suspension request, seeing it or being notified; actioning a stale request (requester disabled or no longer restricted, an approver now exists, the company already suspended), which becomes `dismissed` with `no_longer_eligible`; action versus dismissal versus cancellation races (two connections; one wins, the others get the generic result with no duplicate audit); repeated decision calls; updates to immutable request fields (refused); the shared eligibility predicate (status, branch scope, requester and target exclusion, restricted-set changes around filing); a new bootstrap request during suspension (refused); fulfilment during suspension of a request filed earlier, with eligibility re-checked; acceptance during suspension (refused); acceptance after reactivation re-checks; the bootstrap clears no restrictions | Full sequence: suspension request actioned, pre-existing bootstrap fulfilled during suspension, reactivation, acceptance, the new admin disables the hostile user. Final review: an admin-equivalent hostile user (revoke their roles, then request the bootstrap, then file the suspension request, then the platform actions it); fulfilment during suspension of a request filed before it, and refusal for any other; the request expiring during suspension (a new request after reactivation); cancellation by a restricted member who is not all-branch admin-equivalent (refused); with two legitimate admins both restricted for the target, a second-admin request (refused, not eligible) while an approved `org_admin` invitation succeeds and the new admin disables the target |
| P38 | Owner decisions recorded after the freeze (11.11, section 10) | Fulfilment after `second_admin_request_seconds`; acceptance after `second_admin_invitation_seconds`; both clocks running through a suspension; re-issuing, extending or reactivating an expired invitation (refused); sign-in, Google sign-in, a password reset or session binding for the pending account (refused); a second request for the same email while the pending account holds a credential, a grant or an open invitation, or belongs to another company (generic error); a new request reusing the old token, authorization or expiry (refused) | Expiry voids the request and authorization, deletes the bootstrap grant and keeps every record and audit event; a fresh request for the same email passes eligibility, is fulfilled on the same account with a new token and a new 72-hour expiry, and is accepted |
| P20 | Parameters                                         | Functions refuse when a parameter they need is missing                                                                                                                                                                                                                                                                                                                                 | Functions run with synthetic parameters                                                           |

## 15. Scope estimate

| Item                    | Estimate                                                                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| New definer functions | About 62: 25 for `acube_app`, 12 for `acube_auth`, 19 for `acube_platform`, plus internal and owner-only helpers (v6 adds the approval, second-admin and re-issue functions) |
| Migration | Roughly 2,200 lines, including the `Down` sections. Split into 00008 (binding and credentials) and 00009 (delegation and approval), each with its own tests |
| Database tests | Five new test files (adding `11_delegation.sql`) plus the rewritten existing files: roughly 380 to 450 assertions |
| Other changes           | `roles.sql` (`acube_auth`), the new `database.sql`, `test.sh`, sqlc query updates, the permission-code check                               |

## 16. Independent reviews

| Review                                                                                      | Version | Verdict                                           | Findings and how they were handled                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Codex                                                                                       | v1      | REJECT                                            | `acube_auth` could impersonate users (fixed by the assertion, owner decision); implementation absent; privilege audit needed; test cases; logged versus unlogged table; PgBouncer; `acube_auth` grants; job tokens; definer-function policy; restore                                                                                                                                              |
| Codex                                                                                       | v2      | APPROVE WITH CHANGES, no fundamental flaw         | Function allowlist; signer boundary; `acube_auth` grants; guard first; reset abuse; constant-time comparison; stale rows                                                                                                                                                                                                                                                                             |
| Database and security reviewer (ECC `security-reviewer` and `database-reviewer` checklists) | v2      | APPROVE WITH CHANGES, no fundamental flaw         | Default privileges ineffective (confirmed); two-step bypass through raw `acube_auth` inserts; raw tokens in the outbox; key installation leak and logging; logical restore; cost per request; unspecified paths before binding; policy composition; leftover lookups; session-level state                                                                                                         |
| Codex                                                                                       | v3      | APPROVE WITH CHANGES, no fundamental flaw         | Caller-controlled `privileged` (now derived, 11.2); tenant-creation grants (validated against `app.permission_codes`, 11.3); trusted-device check (11.2); caller-chosen tokens (generated in the database, rule 4); exact allowlist (section 11); invitations for enrolled users (refused, 11.2); challenge binding (11.2); D10 trigger (11.4); policy tests (P14)                               |
| Database and security reviewer                                                              | v3      | APPROVE WITH CHANGES, no fundamental flaw         | `acube_app` could rewrite other users' credential rows (closed now at the owner's choice: G6 to G8, sections 8 and 11.1); platform code could forge a verified session (no platform table privileges, 11.3); `privileged` derived; recovery-code brute force counted in the function; `link_google` `ctx` length-prefixed with `sub` taken from the invitation; sliding expiry versus `ROLLBACK` (`app_touch_session`, committed); `DISCARD ALL` and pgx's statement cache (Prompt 07 resets the cache or uses describe-exec mode, tested); `oidc_sign_in_flows` grants (section 8); `purge_stale_bindings` (11.4) |
| Codex                                                                                       | v4      | APPROVE WITH CHANGES, no fundamental flaw         | Enrolment rule; reset-request specification; platform admin lifecycle; `platform_sign_in` checks; delegation rule (owner decisions); company constraint and generic failure; global `aid` key. All in sections 11.1, 11.5 and 11.6 |                                                                                                                                                                                                                                                                                                                                                                                                     |
| Database and security reviewer                                                              | v4      | APPROVE WITH CHANGES, no fundamental flaw         | Role-assignment escalation (owner decisions: subset of `may_assign`, no self, last admin; section 11.5); admin functions need a verified session for privileged users (11.5); employee link and code (11.6); `reauth` assertion (11.6); missing Prompt 07 functions (11.6); platform enrolment token (11.6); TOTP step reuse (11.6); audit actor (11.6); invitation email probe (11.1) |
| Codex | v5 | APPROVE WITH CHANGES, no fundamental flaw | Role editing must check `may_assign` per changed row (D-8); invitation acceptance serialized (D-9); `reauth` TOTP context (9.2); catalogue removals (D-10); initial grants audited (D-11) |
| Database and security reviewer | v5 | APPROVE WITH CHANGES, no fundamental flaw | Second-account bypass of separation of duties (owner: two-person approval, 11.7); `ListUserGrants` lacks a `use` filter (fixed, with a static check); `REPEATABLE READ` defeats the lock (read committed required, D-5); `FOR UPDATE` blocks foreign-key checks (`FOR NO KEY UPDATE`); acceptance races (D-9); acting against stronger users (owner: dominance, 11.8); new codes added by role name (by effective rights, D-7); role editor (D-8); company creation (owner: defaults and re-issue, 11.10); platform codes in tenant roles (scope foreign key); branch scope (owner: 11.9); catalogue entries |
| Codex | v6 | Findings without a verdict label | Dominance includes latent grants (11.12 E); role-edit state machine (11.12 B); one-transaction acceptance and lock order (11.12 D); re-issue timestamp and lock (11.12 I). The ADR was reported missing, but it exists (reviewer miss). Two findings concerned the not-yet-written implementation, which is expected at the design stage |
| Database and security reviewer | v6 | APPROVE WITH CHANGES, no fundamental flaw | A sole admin could create an admin-equivalent user through non-sensitive edits (owner: approval triggers A to C, 11.12 A); invitation re-issue could take an approved grant (tokens only to the outbox, fixed email, dominance, bootstrap users excluded, 11.12 C); role-change requests (11.12 B); migration locking and default seed (11.12 H); second-admin states and repeat (owner: repeatable, 11.12 G); grants that already exist (11.12 F); acceptance outcomes unified (11.12 D); finance_viewer is also gated (texts corrected); email-only identity check (R-DEL-1) |
| Codex | v7 | Findings without a verdict label; no remaining unapproved path | Branch expansion of sensitive codes (11.14); admin-equivalence across branch-limited grants (owner: all branches only, 11.5 and 11.14); test combinations (P30) |
| Database and security reviewer | v7 | APPROVE WITH CHANGES, no fundamental flaw | Account takeover by reactivation or recovery (owner: approval, 11.13); branch widening (11.14); catalogue removal creating admins (set assertion, 11.15); migration lock cycle (fixed order, `lock_timeout`, maintenance window, 11.15); stale earlier text (corrected in place in v8); bulk and role-change approver exclusions (11.15); acceptance lookup without a lock (11.15) |
| Codex | v8 | Findings without a verdict label; no remaining unapproved path | Rights removal makes recovery immediate (sticky protection, 11.16 A); canonical digest (11.16 E); concurrent approval (11.16 D); stale lock list in 11.12 H (corrected) |
| Database and security reviewer | v8 | APPROVE WITH CHANGES, no fundamental flaw | Recovery slipped in while a grant awaits approval (pending requests protect; recovery invalidates; account digest on approval; history shown, 11.16 A and B); protection judged without the lock (11.16 C); digest fields (11.16 E); unlock (immediate, 11.16 F); leftover ADR and R-DEL-1 wording (reworded); the D-3 relaxation removed (11.16 G); test gaps (P31) |
| Codex | v9 | APPROVE WITH CHANGES, no fundamental flaw | A pending request protects only temporarily (owner: recovery-actor separation, 11.17); deletion and recreation (no deletion path, 11.18); exact digest inputs (11.18); R-DEL-1 stated once (11.18) |
| Codex | v10 | APPROVE WITH CHANGES, no fundamental flaw | A confederate could move the restriction (owner: cumulative, 11.17); fresh sign-in combinations and timestamp mutability (credential epochs and `cv`, 11.17; P32) |
| Database and security reviewer | v10 | APPROVE WITH CHANGES, no fundamental flaw | The recoverer could end their own restriction by recovering again (fixed baseline; restricted actors cannot recover; no-op refused); timestamp ordering (epochs under the lock); a restricted recoverer approving the action that frees them (owner: barred from all recovery and `clear_protection`); definition of a recovery action; test gaps (P32) |
| Codex | v11 | APPROVE WITH CHANGES, no fundamental flaw | Challenge-to-sign-in binding; epoch removal and re-add rules; no decrease and overflow; clearance versus recovery race tests (all in 11.17, P33) |
| Database and security reviewer | v11 | APPROVE WITH CHANGES, no fundamental flaw | Sign-in `cv` re-checked at completion (11.17 Step A); company-first lock order in credential functions (11.17); email after clearance (owner: two-step clearance with email ownership, 11.17); lookups return epochs, `cv` format and MAC version; documented consequences; test gaps (P33) |
| Codex | v12 | APPROVE WITH CHANGES, no fundamental flaw | Stolen qualifying session (`reauth` with pre-baseline `cv` at the final step); end-to-end recoverer-controlled-email route (P34); address comparison rule (`lower(btrim())`) |
| Database and security reviewer | v12 | APPROVE WITH CHANGES, no fundamental flaw | Recoverer blocking clearance by revoking or disabling (owner: restricted actors barred); stolen session (`reauth`); self-service email change only inside clearance; documented consequences; parameter, single attempt, re-check of the address, reset suppression in 11.6 and 11.13; test gaps (P34); social engineering recorded |
| Codex | v13 | APPROVE WITH CHANGES, no fundamental flaw | `reauth` purpose table omitted the clearance functions (fixed in 9.2); D-3 boundary tests (P35); suspension during clearance (owner: invalidate and restart, 11.17) |
| Database and security reviewer | v13 | APPROVE WITH CHANGES, no fundamental flaw | A restricted sole admin cannot contain a hostile user (owner: request plus second approval, suspension request, 11.17); a settings change can shorten the qualifying session (clearance window); `reauth` TOTP step must be new; Google-only `reauth`; test gaps (P35) |
| Codex | v14 | APPROVE WITH CHANGES, no fundamental flaw | Attempts could block containment indefinitely (expiry and cancellation); D-3 on direct and approved containment and role revocation; suspension request limits (owner decision); password `reauth` without a password |
| Database and security reviewer | v14 | APPROVE WITH CHANGES, no fundamental flaw | Attempt cycling (expiry, notifications, direct disable invalidates); suspension request leakage and abuse (owner: narrow eligibility, coded reasons, lifecycle); approval wording; suspension lock mode; test gaps (P36) |
| Codex | v15 | APPROVE WITH CHANGES, no fundamental flaw | Decision concurrency; shared eligibility predicate; request immutability and repeated decisions; WF-01b wording. All fixed in v16 |
| Database and security reviewer | v15 | APPROVE WITH CHANGES, no fundamental flaw | The target could cancel the request or was notified (excluded); a stale request actioned (re-check, `no_longer_eligible`, already-suspended refusal); suspension pauses but cannot remove (owner: bootstrap during suspension); test gaps (P37) |
| Codex | v16 (final) | APPROVE WITH CHANGES, no fundamental flaw | WF-01b: target excluded from notifications; filer and canceller conditions. Both fixed. No new business decision |
| Database and security reviewer | v16 (final) | APPROVE WITH CHANGES, no fundamental flaw | The 11.1 catalogue contradicted the cancellation rule (fixed); 11.11 refused fulfilment during suspension (fixed: requests filed before the suspension; expiry keeps running, owner decision); an admin-equivalent hostile user (revoke roles first, documented and tested); all legitimate admins restricted (the premise was incorrect: an approved `org_admin` invitation works; the owner withdrew the eligibility extension); tests added to P37 |
| Database and security reviewer | v9 | APPROVE WITH CHANGES, no fundamental flaw; all v8 findings closed | Flag set for every path to protection, including the backfill, triggers and catalogue migrations (11.16 A); lockout left out of the grant-approval digest (11.16 B); a pending request never sets the flag; `clear_protection` refused while protected; digest scope encoding and `recovery_protected` field (11.16 E). R-DEL-1 acceptance remains the owner's decision |

**Pool and session hygiene** (applies to every role):

- **Connection reuse.** A binding is valid only within its transaction.
- **pgx pool.** On release, reset connections with `DISCARD ALL` outside a transaction, and clear pgx's statement cache in the same reset hook, or use describe-exec mode. Prompt 07 tests pool reuse in Go.
- **Pool modes.** PgBouncer in session or transaction pooling only.
- **Server settings.**
  - `max_prepared_transactions = 0`.
  - `idle_in_transaction_session_timeout` is set.
  - `log_statement` stays below `all`; `log_parameter_max_length = 0`; `log_parameter_max_length_on_error = 0`.
- **Operations and hosting.**
  - PostgreSQL 18 or later.
  - `pgcrypto` installed by the database owner into schema `ext`. It is listed as supported on Amazon RDS and Aurora, Google Cloud SQL and Azure Flexible Server. Confirming this on the chosen host is a BR-INFRA-001 requirement.
  - Per-request cost (one row write and one transaction ID per request) is measured in Prompt 11, as a gate before production.
  - Read replicas cannot serve tenant queries.

## Addendum A-2026-12-10-W4 (migration 00013)

This addendum records two corrections made in implementation; it does not edit the frozen text above.
- `auth_two_step_context(challenge_token)` also returns the challenge's `user_id` and the authenticator's `confirmed_epoch`. Section 11.17 requires the `two_step` assertion's `cv` to equal `confirmed_epoch`, and D4 encrypts the TOTP secret under the user's ID as associated data; the API had neither value.
- `auth_complete_two_step_recovery` takes `p_request_id` and records `auth.two_step_failed` for a wrong recovery code (Gate 1 F2), as `auth_record_two_step_failure` does for a wrong TOTP code.

Decision record: IMP-051.

## Addendum A-2026-12-10-W4b (migration 00014)

This addendum records an addition made in implementation; it does not edit the frozen text above.
- `auth_pending_totp(session_token)` (`acube_auth`): the live session user's unconfirmed authenticator (user ID, ciphertext). The API decrypts it, checks the confirming code and signs `totp_enrol` with ctx `hex(sha256(ciphertext)):<step>` (section 9.2).
- `auth_reauth_context(session_token)` (`acube_auth`): the live session's ID and user, the password hash and `set_epoch`, the password lock, and the confirmed authenticator's ciphertext, `confirmed_epoch` and lock. The API verifies the credential and signs `reauth` (section 9.2, owner condition 1).
- Both use the conditions of `bind_session` (section 7) through the owner-only `find_live_session`, write nothing, and leave the `acube_app` grants of section 8 unchanged.

Decision record: IMP-052.

## Addendum A-2026-12-10-W5 (migration 00015)

This addendum records an addition made in implementation; it does not edit the frozen text above.
- `auth_password_reset_context(token)` (`acube_auth`, read-only): for a live reset token (unused, unexpired, active user and company, as in `auth_confirm_password_reset`), the company's `password_min_length` and the account's email. The API applies BR-SEC-001 before hashing; `auth_confirm_password_reset` is unchanged.

Decision record: IMP-053.

## Addendum A-2026-12-11-W9 (migration 00016)

This addendum records an addition made in implementation; it does not edit the frozen text above.
- `auth_invitation_context(token)` (`acube_auth`, read-only): for an open invitation (the conditions of `find_open_invitation`), the company's `password_min_length` and the invitee's email. The API applies BR-SEC-001 before hashing the first password; `auth_accept_invitation` is unchanged.

Decision record: IMP-058.
