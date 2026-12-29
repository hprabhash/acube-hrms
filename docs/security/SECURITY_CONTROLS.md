# Security controls

- **Status:** Prompt 06, updated 2026-12-09 (P06-E). This file is complete for Prompt 06. Controls built in later prompts are marked as such.
- **Status values:**
  - **Implemented (database):** migrations 00008 and 00009 enforce it in PostgreSQL. The database tests named in the Evidence column prove it, run on the local PostgreSQL 19 (`db/scripts/test.sh`: 35 test files, all passing on 2026-12-09). The API and screens that call it are Prompt 07 and 08 work.
  - **Implemented (repository):** a repository file or check enforces it.
  - **Designed:** specified and approved, not yet built. The Phase column names where it is built.
  - **Proposed:** values or a design awaiting the owner's approval. Nothing proposed is enforced.
  - **Blocked:** waits for a named decision.
  - **Accepted:** a risk the owner has accepted. None is accepted yet.
- **No control here is production-ready.** Gate 1 approved 00008 for local development and test only. Production readiness needs the Go and Next.js parts, the hosting decisions and the owner's risk decisions (`.project/security/SECURITY_FINDINGS.md`).
- **Sources:** owner decisions D1 to D20 (2026-12-06) and D7 (architecture only), D21 (part) and D22 (2026-12-07); [TENANT_CONTEXT_DESIGN.md](TENANT_CONTEXT_DESIGN.md) v16 (frozen); the Stage D proposal r5 (frozen); ADR-007 Amendment 1; ADR-008 Amendments 1 to 11.

## 1. Tenant isolation and database privileges

| ID        | Control                                                                                                                                 | Threats    | Status                                  | Evidence                                                                               |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------- | ---------- | --------------------------------------- | -------------------------------------------------------------------------------------- |
| SC-TEN-1  | Row-level security reads a binding that only owner functions create, from a raw token or a signed assertion. `app.tenant_id` is ignored | T-T1       | Implemented (database)                  | test 07 (P1 to P6); attack baseline 0 of 15 and `db/security/attack-gate1.sql` 0 of 23 |
| SC-TEN-2  | The binding is valid only for the same connection, server run and transaction                                                           | T-T2       | Implemented (database)                  | test 07 (P8, P10)                                                                      |
| SC-TEN-3  | A transaction is bound once, at its start                                                                                               | T-T1       | Implemented (database)                  | test 07 (P4)                                                                           |
| SC-TEN-4  | With no binding, tenant tables are empty and writes are refused                                                                         | T-T1       | Implemented (database)                  | tests 02, 07 (P9)                                                                      |
| SC-TEN-5  | Pool hygiene: one transaction per request, `bind_session` first, `DISCARD ALL` and statement-cache reset on release                     | T-T2       | Designed (Prompt 07, design section 15) | Go pool tests in Prompt 07                                                             |
| SC-DB-1   | Definer functions use `search_path = pg_catalog, pg_temp` and qualify every name; `TEMPORARY` and `CREATE` are revoked                  | T-T3       | Implemented (database)                  | test 10 (P12, runtime and static)                                                      |
| SC-DB-2   | No `PUBLIC` execute; the global default privileges are fixed; the function list matches the catalogue exactly                           | T-T4       | Implemented (database)                  | test 10 (P11, per-role lists, catalogue fingerprint)                                   |
| SC-DB-3   | Every SQL statement in the application is a parameterized sqlc query; every tenant query filters by company or calls a definer function | T-A1, T-A8 | Implemented (repository)                | `check-sqlc.sh` (132 queries), `check-queries.mjs` (50 queries, 56 definer calls)      |
| SC-PLAT-1 | `acube_platform` has no table privileges; it uses named, audited functions                                                              | T-T5       | Implemented (database)                  | test 10 (P18)                                                                          |

## 2. Credentials and authentication (database part)

| ID        | Control                                                                                                                            | Threats | Status                                                                                            | Evidence                                                                           |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| SC-CRED-1 | No runtime role writes credential rows; self-service and admin actions go through named functions                                  | T-C1    | Implemented (database)                                                                            | test 09 (P14, P15)                                                                 |
| SC-CRED-2 | Two-step state changes only after a database-checked verification                                                                  | T-C2    | Implemented (database)                                                                            | test 09 (P16); `two-connection.sh` (concurrent completion gives one session)       |
| SC-CRED-3 | Password change and removing two-step need a `reauth` assertion for the current session                                            | T-C5    | Implemented (database)                                                                            | test 09 (P22)                                                                      |
| SC-CRED-4 | D10: password change and password reset revoke every session and trusted device of the user                                        | T-I3    | Implemented (database)                                                                            | test 09 ("D10 revokes trusted devices", "password change revokes trusted devices") |
| SC-CRED-5 | Recovery codes: 10 codes of 16 hex characters (64 CSPRNG bits), single use, only SHA-256 hashes stored                             | T-I4    | Implemented (database)                                                                            | test 13                                                                            |
| SC-CRED-6 | Sign-in and two-step lockout counters (BR-SEC-001; platform D22) are kept in the database and cannot be reset by the runtime roles | T-I1    | Implemented (database)                                                                            | tests 09, 10                                                                       |
| SC-AUTH-1 | HMAC assertions: purpose, context and subject bound; single use; key unreadable by runtime roles                                   | T-C3    | Implemented (database)                                                                            | test 08 (P7, P20); shared Go test vector in Prompt 07                              |
| SC-PLAT-2 | Platform sessions are created and verified only by functions that check assertions; enrolment needs an operator-issued token       | T-C4    | Implemented (database). The hardening of the first enrolment (Stage D E10) is **Blocked** (KL-25) | test 10 (P18)                                                                      |

## 3. Role delegation, approval, recovery and containment

The rules are in ADR-008 Amendments 1 to 11, ROLE_PERMISSION_MATRIX.md section 5a and TENANT_CONTEXT_DESIGN.md sections 11.5 to 11.17. API and frontend checks are usability aids only; PostgreSQL is the boundary. The per-requirement trail is `.project/implementation/SECURITY_IMPLEMENTATION_TRACEABILITY.md`.

| ID        | Control                                                                                                                                                                                                                                          | Threats      | Status                                                                                            | Evidence                                                                           |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------ | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| SC-DEL-1  | A role is granted only if the assigner holds may-assign for every code in it; otherwise the whole assignment is refused. Applies to single and bulk assignments                                                                                  | T-D2         | Implemented (database)                                                                            | tests 18, 20, 21                                                                   |
| SC-DEL-2  | Nobody assigns, removes or changes their own roles                                                                                                                                                                                               | T-D1         | Implemented (database)                                                                            | tests 19, 20, 21                                                                   |
| SC-DEL-3  | At least one active organization-admin-equivalent user always remains (effective rights only, ADR-008 Amendment 4)                                                                                                                               | T-D4         | Implemented (database)                                                                            | tests 18, 19, 21                                                                   |
| SC-DEL-4  | Invitation grants are re-checked against the granter's current rights at acceptance                                                                                                                                                              | T-D3         | Implemented (database)                                                                            | test 24                                                                            |
| SC-DEL-5  | Role, status and role-permission changes are serialized per company (`tenants` row lock)                                                                                                                                                         | T-D4, T-D5   | Implemented (database)                                                                            | test 19; `two-connection.sh` (mutual-disable and concurrent-approval races)        |
| SC-DEL-6  | May-assign rights never authorize use. Every use check filters `grant_kind = 'use'`                                                                                                                                                              | T-D6         | Implemented (database and repository)                                                             | test 18; `check-queries.mjs` rule                                                  |
| SC-DEL-7  | No wildcard. Each migration that adds a tenant code states its delegation default                                                                                                                                                                | T-D7         | Implemented (repository)                                                                          | `check-permission-codes.mjs` (30 codes, 8 sensitive); test 18                      |
| SC-DEL-8  | Every grant, revoke and refusal is audited with actor, target and outcome                                                                                                                                                                        | T-D8         | Implemented (database)                                                                            | tests 16, 19, 20, 21; `check-audit-actions.mjs`                                    |
| SC-DEL-9  | Permission checks return false for a privileged user whose session is not two-step verified                                                                                                                                                      | T-D9         | Implemented (database)                                                                            | test 18                                                                            |
| SC-DEL-10 | Sensitive roles need approval by a different active admin-equivalent user, bound to the role version and re-checked at approval and acceptance. Revocation is immediate                                                                          | T-D10, T-D11 | Implemented (database)                                                                            | tests 20, 21, 24                                                                   |
| SC-DEL-11 | Dominance: actions on another user need may-assign coverage of the target's rights. Never on oneself                                                                                                                                             | T-D12        | Implemented (database)                                                                            | tests 19, 20, 22, 23                                                               |
| SC-DEL-12 | Branch-scope delegation, checked independently of may-assign                                                                                                                                                                                     | T-D13        | Implemented (database)                                                                            | tests 18, 20, 22                                                                   |
| SC-DEL-13 | Company creation uses the seeded default roles only. Platform functions never return invitation tokens (encrypted mailer outbox)                                                                                                                 | T-D14        | Implemented (database)                                                                            | tests 23, 25                                                                       |
| SC-DEL-14 | The bootstrap exception is limited to the first and second admin, backed by an authorization record, single use, and re-checked at acceptance                                                                                                    | T-D15        | Implemented (database)                                                                            | tests 25, 26, 27                                                                   |
| SC-DEL-15 | Approval is required whenever the resulting effective state makes a user admin-equivalent, or adds sensitive `may_assign` or `use`, by any path                                                                                                  | T-D16        | Implemented (database)                                                                            | tests 20, 21                                                                       |
| SC-DEL-16 | Invitation tokens go only to the encrypted outbox. Re-issue goes to the same person, needs dominance, and excludes bootstrap users                                                                                                               | T-D17        | Implemented (database)                                                                            | tests 23, 24                                                                       |
| SC-DEL-17 | Recovery and restoration of protected accounts need approval, bound to a digest of the target's rights, executed atomically. Removing access stays immediate                                                                                     | T-D18        | Implemented (database)                                                                            | tests 28, 29                                                                       |
| SC-DEL-18 | Effective state is (code, kind, branch scope). Admin-equivalence requires all branches. Widening is a gain                                                                                                                                       | T-D19        | Implemented (database)                                                                            | tests 18, 20                                                                       |
| SC-DEL-19 | Cumulative recovery-actor restrictions; cleared only by a qualifying sign-in with pre-baseline credentials                                                                                                                                       | T-D20        | Implemented (database)                                                                            | tests 29, 30, 32, 33                                                               |
| SC-DEL-20 | Clearance needs a qualifying sign-in plus fresh email ownership. Password resets are blocked while the email is recovery-controlled                                                                                                              | T-D21        | Implemented (database) for the email steps. The reset-request function is Prompt 07 (design 11.6) | tests 32, 33                                                                       |
| SC-DEL-21 | Restricted actors cannot disable the target or revoke their sessions or devices. The final clearance step needs a `reauth` with pre-baseline credentials                                                                                         | T-D22, T-D23 | Implemented (database)                                                                            | tests 30, 31, 33                                                                   |
| SC-DEL-22 | A restricted actor's containment runs only with a second approval, never while clearance is pending. Suspension invalidates clearance attempts atomically                                                                                        | T-D25, T-D26 | Implemented (database)                                                                            | tests 31, 34                                                                       |
| SC-DEL-23 | Suspension requests: narrow eligibility, coded reasons only, one open request, enforced lifecycle, target kept in the tenant boundary, minimal platform view. Clearance attempts expire and can be cancelled                                     | T-D27        | Implemented (database)                                                                            | tests 32, 35                                                                       |
| SC-DEL-24 | Suspension-request decisions are serialized, request rows immutable, eligibility re-checked when actioned, target excluded. A second-admin request filed before a suspension can be fulfilled during it, with acceptance only after reactivation | T-D25, T-D27 | Implemented (database)                                                                            | test 35; test 27 (suspension section, added in P06-E and mutation-tested, IMP-029) |

## 4. OWASP ASVS 5.0 mapping

Chapter level. Requirement-level verification belongs to Prompt 10 and Prompt 18, once the API and the web app exist.

| ASVS 5.0 chapter                        | Where it is addressed                                                                                                                                          | Status                                                                    |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| V1 Encoding and Sanitization            | React escaping; no `dangerouslySetInnerHTML` with user data; parameterized SQL (SC-DB-3)                                                                       | SQL: Implemented (repository). Web: Designed (Prompt 08)                  |
| V2 Validation and Business Logic        | Contract validation at the API boundary (r5 §C.2a); business invariants in database functions (sections 1 to 3); rate limits (section 8)                       | Database: Implemented. API: Designed (Prompt 07). Limits: Proposed        |
| V3 Web Frontend Security                | Headers and CSP (section 11); `__Host-` cookies; CSRF (ADR-007)                                                                                                | Designed (Prompts 07 and 08)                                              |
| V4 API and Web Service                  | OpenAPI contract with 22 checked rules: public-operation allowlist, authorization metadata on every operation, problem+json errors                             | Implemented (repository): `openapi/scripts/check-contract.mjs`            |
| V5 File Handling                        | Section 10 (D8)                                                                                                                                                | Proposed                                                                  |
| V6 Authentication                       | Sections 2 and 6; ADR-007 Amendment 1                                                                                                                          | Database: Implemented. Go: Designed (Prompt 07)                           |
| V7 Session Management                   | Server-side sessions, rotation, revocation, idle and absolute limits (BR-SEC-001, D22)                                                                         | Database: Implemented. Cookies and timers: Designed (Prompt 07)           |
| V8 Authorization                        | Sections 1 and 3; permission codes, never role names; object-level checks                                                                                      | Database: Implemented. API object checks: Designed (Prompt 07)            |
| V9 Self-contained Tokens                | Database assertions are the only self-contained tokens; there are no browser JWTs (SC-AUTH-1)                                                                  | Implemented (database)                                                    |
| V10 OAuth and OIDC                      | Google: Authorization Code with PKCE, state and nonce; issuer plus subject as the key; linking only through an invitation or a signed-in session (BR-AUTH-003) | Database linking: Implemented. Flow: Designed (Prompts 07 and 17)         |
| V11 Cryptography                        | Section 7 (D4); Argon2id; HMAC-SHA-256 assertions; OpenPGP outbox encryption                                                                                   | Assertions and outbox: Implemented (database). Field encryption: Designed |
| V12 Secure Communication                | TLS everywhere, including to the database (`sslmode=verify-full` in production)                                                                                | Designed (Prompt 13, BR-INFRA-001)                                        |
| V13 Configuration                       | Section 7 (D5); `.env.example`; least-privilege roles; no secrets in Git                                                                                       | Partly implemented (repository): `.env.example`, gitleaks workflow        |
| V14 Data Protection                     | Sensitivity tags in the contract; field encryption (D4); retention blocked (D12)                                                                               | Designed; retention Blocked                                               |
| V15 Secure Coding and Architecture      | Modular monolith with database-enforced boundaries; dependency scanning (section 12)                                                                           | Partly implemented                                                        |
| V16 Security Logging and Error Handling | Section 9 (D14); immutable tenant audit log; RFC 9457 errors with no stack traces or `DETAIL`                                                                  | Audit: Implemented (database). Logs and alerts: Designed (Prompt 07)      |
| V17 WebRTC                              | Not used                                                                                                                                                       | Not applicable                                                            |

## 5. OWASP API Security Top 10 (2023) mapping

| Risk                                                 | Controls                                                                                                                                                                                                                                                                      | Status                                                                                                        |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| API1 Broken Object Level Authorization               | Row-level security bound to the session's company (SC-TEN-1 to SC-TEN-4); definer functions check the record; out-of-scope and other-company records return `404`                                                                                                             | Database: Implemented. Per-endpoint `404` tests: Prompt 07                                                    |
| API2 Broken Authentication                           | Sections 2 and 6; lockout; generic errors; assertions; two-step for privileged roles                                                                                                                                                                                          | Database: Implemented. Rate limits: Proposed (D7)                                                             |
| API3 Broken Object Property Level Authorization      | Writes go through database functions with named parameters only, so no request can set an unlisted column (mass assignment). Response fields are defined by the contract, with sensitive fields tagged (`x-acube-sensitivity`) and returned only with the matching permission | Database writes: Implemented. Request decoding that rejects unknown fields, and response filtering: Prompt 07 |
| API4 Unrestricted Resource Consumption               | Seven rate-limit policies (section 8); page-size limits; upload and export limits (sections 10 and 11)                                                                                                                                                                        | Proposed                                                                                                      |
| API5 Broken Function Level Authorization             | `x-acube-authorization` on every operation; permission checks inside PostgreSQL; platform and tenant permissions never mix                                                                                                                                                    | Implemented (database and repository)                                                                         |
| API6 Unrestricted Access to Sensitive Business Flows | Two-person approval, dominance, recovery restrictions (section 3); rate limits on credential recovery                                                                                                                                                                         | Database: Implemented. Limits: Proposed                                                                       |
| API7 Server-Side Request Forgery                     | The server fetches no user-supplied URLs. OIDC endpoints are fixed configuration. Any future URL fetch needs an allowlist and a review                                                                                                                                        | Designed                                                                                                      |
| API8 Security Misconfiguration                       | Headers and CSP (section 11); CORS: same origin only, no CORS headers; least-privilege database roles; CI scanning                                                                                                                                                            | Roles: Implemented. Rest: Designed                                                                            |
| API9 Improper Inventory Management                   | One contract, `/api/v1`; operations not in the contract are refused; generated client                                                                                                                                                                                         | Implemented (repository)                                                                                      |
| API10 Unsafe Consumption of APIs                     | Provider contracts with fakes (Prompt 17); Google tokens verified (issuer, audience, signature, nonce); mailer and storage behind interfaces                                                                                                                                  | Designed (Prompt 17)                                                                                          |

## 6. Identity controls (D6, D9, D10, D19, D22)

- **D6, minimum security settings (approved).** Organizations may make the security settings stricter than the approved defaults, but never weaker. No new numbers are introduced.
  - Enforcement: application validation (Prompt 07), and database constraints where the setting is stored.
  - Status: Designed.
- **D9, breached-password screening (approved).**
  - **List.** An offline, versioned list of common and breached passwords is bundled with the API. No password, password hash or hash prefix is ever sent to a third party.
  - **Updating the list.** The list is updated through a reviewed pull request that records:
    - the list's source, version and checksum;
    - its licence;
    - its size.

    Screening compares a normalized form of the password, and the list is loaded into memory at start-up.

  - **Testing.** Unit tests check that:
    - listed passwords are refused;
    - near-misses that pass the policy are accepted;
    - the refusal message does not reveal whether a password appeared in a breach rather than a common-password list;
    - screening runs before hashing.
  - **Status:** Designed (Prompt 07). The source list itself is a selection for the owner to approve with Prompt 07.
- **D10, revocation (approved).** SC-CRED-4. Any future admin-initiated credential reset must revoke sessions and devices the same way. Such actions have no approved permission code yet (KL-18).
- **D22, platform admin values (approved).** These are the values in `.project/BUSINESS_RULE_DECISIONS.md`. Platform two-step lockout and sessions are enforced by 00008 (test 10). The platform idle and absolute timers live in the session rows created by the database.
- **D19, sign-in lookup exposure (accepted provisionally).**
  - **Why it is needed.** Go verifies the Argon2id hash, because PostgreSQL has no Argon2id. So the sign-in step must read the hash for the identifier entered.
  - **What it returns.** `app.find_sign_in_account(identifier)` returns, for an active company only:
    - user ID and company ID;
    - user status;
    - the Argon2id hash;
    - the lockout counters;
    - the credential epoch.
  - **How access is restricted.**
    - Only `acube_auth` may execute the lookup.
    - `acube_auth` holds no tenant-table privilege at all (test 10).
    - The hash never appears in any API response, and never in logs.
  - **How enumeration is prevented.**
    - The same `401 invalid_credentials` for an unknown identifier, a wrong password and a disabled account.
    - Failures count per identifier, existing or not, as the contract states.
    - Go verifies against a fixed dummy hash when no account matches, so timing does not reveal existence (Prompt 07 requirement).
    - The `sign-in` rate limit (D7; values pending).
  - **Monitoring.**
    - `auth.sign_in_failed` is audited for existing accounts.
    - Unknown-account attempts produce no tenant audit row (Gate 1 accepted limitation). Prompt 07 must log them as security events (section 9) and rate-limit them.
  - **Residual risk (R-DB10-3).** SQL running as `acube_auth` can read any account's hash by identifier. A compromised API process can therefore attempt offline cracking of the hashes it looks up. Argon2id slows this.
  - **Revisit** if the implementation needs wider permissions than these.

## 7. Keys and secrets (D4, D5)

### 7.1 Field encryption (D4, approved design)

- **Algorithm.** AES-256-GCM, from the Go standard library (`crypto/aes`, `crypto/cipher`). No custom cryptography.
- **Envelope.** Each encrypted value has its own random data key. The data key is wrapped by a key-encryption key (KEK) that has a version.
- **Stored format (versioned).** `format version | KEK version | wrapped data key | nonce | ciphertext and tag`.
  - The additional authenticated data binds the company ID, the table, the column and the row ID, so a ciphertext cannot be moved to another row or company.
- **Keys are separate from the data.**
  - Development uses a clearly labelled development-only KEK from the environment (`.env.example`).
  - Production uses a provider-independent key-management interface: wrap, unwrap, current version.
  - The cloud KMS is blocked by BR-INFRA-001.
- **Rotation.**
  - A new KEK version becomes current, and old versions stay usable for decryption.
  - A background job (Prompt 09) re-wraps data keys and records progress.
  - A version is retired only when no value uses it.
- **Never logged.** No key and no plaintext of a sensitive field is ever logged.
- **What is encrypted.**
  - TOTP secrets: `secret_ciphertext`, written by the API.
  - Bank details.
  - Identity numbers, once BR-DATA-002 allows them to be collected.
- **Status:** Designed (Prompt 07). Production key management: Blocked (BR-INFRA-001).

### 7.2 Secrets (D5)

- **Interface.** A provider-independent secrets interface: get a named secret and its version; refresh on rotation. The production provider is chosen with hosting (BR-INFRA-001), and none is implemented now.
- **Storage.**
  - Development: `.env.local`, which Git ignores.
  - Production: the chosen secrets manager. Never files in images, and never environment files committed anywhere.
  - `.env.example` holds placeholders only.
- **Access control.** Each service identity reads only its own secrets:
  - the API reads the database URLs for `acube_app`, `acube_auth` and `acube_platform`, the assertion key, the KEK access and the OIDC secret;
  - the mailer reads its private key and its database URL.
- **Rotation.** Overlapping versions:
  - the assertion key is rotated by its install, `verify_only` and retire steps (design 9.4);
  - the mailer key by install and retire;
  - database passwords by adding the new password, deploying, then removing the old one.

  The owner sets the rotation frequency.

- **Revocation.** Incident playbooks 4.1 to 4.3 in [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md).
- **Auditability.** The provider's access logs. The use of operator functions (installing and retiring keys) is recorded in the incident or change record.
- **Status:** Partly implemented (repository): `.env.example`, `.gitignore`, the gitleaks workflow. The rest is Designed or Blocked.

## 8. Rate limits (D7)

| Policy                | Applies to                                                        | Scope                                                      | Values                                                                                                 |
| --------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `sign-in`             | Password sign-in, platform sign-in, Google callback               | Anonymous: per identifier and per client address           | **Proposed** in `.project/security/PROMPT06_FINAL_DECISIONS_PACKAGE.md` section 3.3; not approved (P3) |
| `two-step`            | Two-step verification, platform two-step                          | Per challenge or session, and per client address           | Proposed there; not approved (P3). E10 waits for it (KL-25)                                            |
| `credential-recovery` | Password reset request and confirm, invitation inspect and accept | Anonymous: per identifier or token, and per client address | Proposed there; not approved (P3)                                                                      |
| `standard-read`       | Signed-in reads                                                   | Per user                                                   | No numbers until usage is known (P4)                                                                   |
| `standard-write`      | Signed-in writes                                                  | Per user                                                   | No numbers until usage and bulk sizes are known (P4)                                                   |
| `upload`              | Upload start and finish                                           | Per user and per company                                   | Waits for D8 (P4)                                                                                      |
| `export`              | Export start                                                      | Per user and per company                                   | Waits for D11 (P4)                                                                                     |

- **Approved rules.**
  - Counters are shared across all API servers (A4).
  - Client addresses come from forwarding headers only when the request comes from a trusted proxy that Prompt 07 defines (A5).
- **Contract.** A refused request returns `429` with `Retry-After` and the rate-limit headers the contract defines.
- **Status:** the mechanism is Designed (Prompt 07). No limit is enforced until the owner approves its values.

## 9. Security monitoring (D14)

Structured JSON logs, one event per line. Each event carries a fixed `event` name, the time, the request ID, the company and user IDs where known, the client address (once trusted-proxy handling exists), and a result.

**Redaction.** Logs never contain:

- passwords, hashes or tokens;
- cookies, assertion MACs or keys;
- one-time codes or recovery codes;
- email bodies or request bodies with personal data.

Identifiers that are not secret are allowed: user ID, company ID, request ID.

| Event (proposed name)              | When                                                                                                                                       | Source                                      |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| `security.account_locked`          | A sign-in or two-step lock starts (tenant or platform)                                                                                     | API, after the database returns a lock      |
| `security.unknown_account_attempt` | Sign-in for an identifier that matches no account (no tenant audit row exists, Gate 1 limitation)                                          | API                                         |
| `security.tenant_binding_refused`  | `bind_session` refuses a token the API had accepted, or the bound company differs from the one the API expected                            | API, database result                        |
| `security.platform_sign_in`        | Platform sign-in success and failure, two-step success and failure                                                                         | API; the platform audit log also records it |
| `security.privilege_changed`       | Role grants, role edits, approvals, admin-equivalence changes                                                                              | Database audit events, forwarded            |
| `security.sensitive_export`        | Any export start and download                                                                                                              | API, audit event                            |
| `security.authorization_denied`    | `403` or `404` from authorization; repeated denials by one user or address raise an alert                                                  | API                                         |
| `security.session_anomaly`         | Use of a revoked or expired session token; a session used from a new client after two-step; concurrent use patterns that Prompt 07 defines | API                                         |

**Status:** approved (D-08, 2026-12-20) and built (Z-09c, migration 00117, IMP-236). The alert levels are platform parameters (`alert_*` in `app.security_parameters`, installed by `db/security/install-approved-parameters.sql`). The rules are: 10 lockouts in one company within 15 minutes, 20 denials by one person or address within 10 minutes, and more than 3 exports by one person in a day go to the company's admins, in the app and by email. Every platform admin lockout, 50 unknown-account sign-ins from one address within 10 minutes, and every tenant-binding refusal (urgent) go to the platform console and the platform audit log (`platform.security_alert`). Alerts name no person, address or figure.

## 10. Files and uploads (D8): approved (A20) and enforced

The contract has one file purpose today, `employee_document`. The owner approved these values as A20 on 2026-12-10 ("As proposed in SECURITY_CONTROLS §10"). IMP-119 enforces them: one Go policy table per purpose (`apps/api/internal/files/policy.go`), and the database for who may write and read (migration 00056). The production scanner is not chosen yet, so production refuses to start without one; development and tests use `scanfake` (EICAR only). How long rejected-file metadata is kept still waits for BR-DATA-001.

| Item                      | Proposed for `employee_document`                                                                                                                                                             |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Maximum size              | 10 MiB                                                                                                                                                                                       |
| Extensions and MIME types | `.pdf` (`application/pdf`), `.png` (`image/png`), `.jpg` and `.jpeg` (`image/jpeg`). No archives, Office files, SVG or HTML                                                                  |
| Content check             | The first bytes must match the declared type (`%PDF-`, the PNG signature, the JPEG SOI marker). A mismatch is `rejected`                                                                     |
| ZIP-bomb protection       | Archives are not accepted. PDF and image parsers used for scanning or previews run with size, page and decompression limits                                                                  |
| Malware scanning          | Required before a file becomes `ready`. A provider-independent scanner interface returns `clean`, `infected` or `error`. `error` keeps the file pending. The provider is chosen with hosting |
| Storage                   | Private bucket only (ADR-010). Key `tenants/{company id}/files/{file id}`; the original name is metadata only, never part of the key                                                         |
| Pre-signed URLs           | Upload: 15 minutes, as in the contract example. Download: 5 minutes, single object, for an authorized user only                                                                              |
| Quarantine and rejection  | New objects go under a `quarantine/` prefix and move to the final key only when `ready`. Rejected objects are deleted. How long rejected-file metadata is kept waits for BR-DATA-001         |

## 11. Exports (D11): approved (D-08, 2026-12-20) and enforced

The owner approved this proposal as written on 2026-12-20 (D-08, `.project/BUSINESS_RULE_DECISIONS.md`). The export job enforces it (migration 00112, IMP-230), and the audit export (`startAuditExport`, permission `audit.export`) runs on it. The saved-report export (`exportSavedReport`, permission `reports.export`) is made in its request under the viewer's access and kept under the same rules (migration 00113, IMP-231). The values are approved security parameters: `export_max_rows`, `export_daily_starts` and `export_file_seconds` (`db/security/install-approved-parameters.sql`). The bank advice (`payroll.bank_advice.export`) and the statutory files (`payroll.filings.export`) are kept the same way (migration 00114, IMP-232). So are the live report tabs' tables, which the API now makes (`exportReport`, `reports.export`; migration 00115, IMP-233). So are the payroll register, the journal and the payroll reports' tables, with their own permission `payroll.reports.export` (`exportPayrollReport`; migration 00116, IMP-234). So is a month's attendance, a row per person and day, with its own permission `attendance.export` (`exportAttendanceRegister`; migration 00176, IMP-306). So are timesheet hours, with their own permission `timesheets.export` (`exportTimesheetHours`; migration 00187, IMP-317). So are seven lists the design draws an Export on (owner decision D-75, migration 00258): the employee directory (`employees.export`), one's own month of attendance (`attendance.own_export`), one's own project hours (`projects.own_export`), the tax declarations for TDS (`payroll.declarations.export`), the payroll reimbursement claims (`payroll.reimbursements.export`), the loan recovery schedule (`payroll.loans.export`) and the asset requests (`assets.requests.export`). Each is its own permission, held by no role by default (an organisation administrator may assign it); the three payroll ones need it for every branch. Each file holds the rows its list returns to the caller, read through the list's own access check. A cycle's appraisal ratings (`appraisals.export`, D-78 (7), migration 00268) are exported the same way: sensitive, held by no role by default, needed besides `appraisals.manage`, and holding the rating and its label only, never a comment or a review. No data export is made in the browser any more.

| Item             | Approved                                                                                                                                                                |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Permission       | An explicit export permission per export (`audit.export` today); never implied by a view permission                                                                     |
| Execution        | Background job (ADR-009), audited at start and on download                                                                                                              |
| Rows per export  | 100,000                                                                                                                                                                 |
| Concurrency      | One running export per company                                                                                                                                          |
| Frequency        | 10 export starts per user per day                                                                                                                                       |
| File expiry      | 24 hours, then deleted                                                                                                                                                  |
| Download         | Private storage, pre-signed URL valid for 5 minutes, only for the user who started it                                                                                   |
| Company boundary | The job never takes its company from its arguments alone. It binds through a job token tied to that job (design section 13), so it cannot export another company's data |

## 12. Supply chain and CI (D16, D17, D20)

- **Workflow.** `.github/workflows/security.yml` runs four jobs:
  - secrets: gitleaks over the full history;
  - dependencies: OSV-Scanner over every lockfile, with `osv-scanner.toml`;
  - SAST: Semgrep with the pinned rulesets;
  - Go: govulncheck, which activates when Go code exists.

  The workflow's header records the thresholds. Every action is pinned by commit SHA and every image by digest (verified 2026-12-09). The token can only read the repository, no job uses a secret, and nothing is deployed.
  - **Status:** Implemented (repository). It has not run in CI yet, because nothing has been pushed.

- **Versions pinned:**
  - gitleaks v8.30.1;
  - OSV-Scanner v2.7.1;
  - Semgrep 1.188.0;
  - govulncheck v1.10.0;
  - `actions/checkout` v7.0.1;
  - `actions/setup-go` v7.1.0.
- **Local runs on 2026-12-09.**
  - `pnpm audit --prod`: no known vulnerabilities.
  - `pnpm audit` (all dependencies): the 8 development-only advisories of F-11 (4 high, 4 moderate), unchanged.
  - The container scanners were not run locally, because Docker Desktop was not running. Their first run will be in CI, or locally once Docker is started.
- **Exceptions (D20).** The eight F-11 advisories are listed one by one in `osv-scanner.toml`, with a **proposed** expiry of 2027-03-06 that is not approved (P7).
  - After the expiry, the dependency job fails until each advisory is fixed or accepted again.
  - **Proposed review procedure:**
    - before the expiry, re-run the scanners;
    - check for fixed versions of the ESLint toolchain;
    - upgrade in a separate reviewed change;
    - otherwise, ask the owner to extend the exception with reasons.
- **Lockfile and versions.**
  - `pnpm-lock.yaml` is committed, and versions are pinned.
  - TypeScript 5.9.3 is isolated in `@acube/api-client`.
  - No unrelated dependency was upgraded in Prompt 06.

## 13. Headers, CSP, cookies and CORS (F-09)

Designed for Prompts 07 and 08; values that depend on deployment are set in Prompt 13.

- **Content-Security-Policy**, nonce-based and strict:
  - `default-src 'self'`;
  - `script-src 'self' 'nonce-{random}' 'strict-dynamic'`;
  - `style-src 'self' 'nonce-{random}'`;
  - `img-src 'self' data:`;
  - `connect-src 'self'`;
  - `object-src 'none'`;
  - `base-uri 'none'`;
  - `frame-ancestors 'none'`;
  - `form-action 'self'`;
  - Trusted Types for scripts where the frameworks allow it.

  The pre-signed storage origin is added to `img-src` and `connect-src` only when storage is configured.

- **Strict-Transport-Security** with `includeSubDomains`. The max-age and preload decision are set at deployment.
- `X-Content-Type-Options: nosniff`.
- `Referrer-Policy: strict-origin-when-cross-origin`.
- `Cross-Origin-Opener-Policy: same-origin`.
- `Permissions-Policy` that disables the camera, microphone, geolocation and payment.
- `Cache-Control: no-store` on every personalized response and every API response.
- **Cookies:** as in ADR-007, `__Host-`, `Secure`, `HttpOnly` and `SameSite=Lax`.
- **CSRF:** the token plus the `Origin` check.
- **CORS:** none. The API is same-origin through Next.js and sends no CORS headers, so any cross-origin call fails.
- **Errors:** RFC 9457 problem+json with no stack trace, SQL text or PostgreSQL `DETAIL` (IR2-I1).

## 14. Backups (D13) and retention (D12)

- **Backups (Designed; configured in Prompt 13 with hosting).**
  - **Encryption.** Backups are encrypted at rest with a key held apart from the backup storage.
  - **Access.** A separate backup and restore identity that the application cannot use. Access is logged.
  - **Restore isolation.** Restores go to an isolated environment with no route to production. Restored copies are destroyed after use.
  - **Restore drills.** At a frequency the owner sets, with each result recorded.
  - **What a backup contains.** Every company's data, the assertion keys and the mailer public keys. Access to a backup is therefore equivalent to full database access (design 9.4).
- **Retention (Blocked: BR-DATA-001).** No legal retention period is invented, and indefinite retention is not claimed to be compliant. Until the decision exists, the following cannot be built:
  - the purge jobs (Prompt 09);
  - the audit-log retention;
  - the rejected-file cleanup;
  - export file deletion beyond the proposed 24 hours;
  - the backup retention.

## Addendum 2026-12-10: approved values

On 2026-12-10 the owner approved the recommended defaults (`.project/security/PROMPT06_DECISION_STATUS.md` addendum, A6 to A9):

- the D7 limits for `sign-in`, `two-step` and `credential-recovery` (section 8; values in `docs/api/README.md` §4);
- `assertion_max_seconds` = 60;
- `second_admin_invitation_seconds` = 259,200;
- the dev-dependency exception expiry, 2027-03-06.

The D7 limits for the other four policies, the D8 and D11 limits, and the other D21 lifetimes remain unapproved.

## Addendum 2026-12-10 (2): further approvals

The owner approved, on 2026-12-10 (`.project/security/PROMPT06_DECISION_STATUS.md` addendum 2, A10 to A23):

- the D8 file limits in section 10, as proposed;
- the D11 export limits in section 11, as proposed;
- the D7 limits for `standard-read`, `standard-write`, `upload` and `export`, and a password-change rule (section 8; values in `docs/api/README.md` §4);
- every remaining D21 lifetime.

D8 and D11 are enforced when uploads and the audit export are built.
