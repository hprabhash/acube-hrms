# Prompt 06: final outstanding decisions package (design v16, frozen)

- **Date:** 2026-12-07
- **Branch:** `security/threat-model` (not committed)
- **Status:** a decision package for the product owner. It approves nothing, writes no values into the design or the parameter table, and accepts no risk.

Every statement below carries one of these labels:

- **[Approved]:** an existing decision by the owner, with its record.
- **[Fact]:** what a source document says, with file and section.
- **[Analysis]:** my reading of the sources.
- **[Recommendation]:** a proposal waiting for the owner's approval.
- **[Missing]:** information the sources do not provide.

## 1. Purpose and status of the frozen v16 design

**[Fact]** The design is frozen at v16: `docs/security/TENANT_CONTEXT_DESIGN.md`, Status line. Section 16 records the final reviews. Codex and the database/security reviewer both returned APPROVE WITH CHANGES with no fundamental flaw, and the changes were applied before the freeze.

**[Fact]** Nothing is implemented. Every control in `docs/security/SECURITY_CONTROLS.md` (SC-TEN, SC-DB, SC-PLAT, SC-CRED, SC-AUTH and SC-DEL-1 to SC-DEL-24) has status "Designed". `.project/security/SECURITY_FINDINGS.md` lists these Critical or High findings as **open**:

- DB-10, F-01, F-02, F-03, F-04, F-05 and F-07;
- F-06, whose database part is open;
- F-11.

This package changes none of them.

**[Fact]** v16 itself needs no further decision. The items below are parameter values, risk acceptances and one exception expiry, all left open by design. G10 in section 2, and section 10, say that no unapproved value is invented, and that a function needing a missing value refuses to run.

## 2. D21: lifetime of a second-admin request

### 2.1 What v16 defines

- **[Fact]** Section 10 lists the parameter `second_admin_request_seconds` as "Lifetime of a second-admin request", with status "Not decided (D21)". Parameters are stored in seconds: `value integer CHECK (value > 0)`.
- **[Fact]** Section 11.11 says "The request's lifetime is `second_admin_request_seconds` (D21)". At fulfilment it re-checks that "the request is open and unexpired".
  - The company must be `active`, or `suspended` with the request's `created_at` earlier than `tenants.suspended_at`.
  - Acceptance refuses while the company is suspended.
- **[Fact]** Section 11.12 G sets the statuses `open`, `fulfilled`, `completed`, `cancelled`, `expired` and `void`.
  - An open request past `expires_at` becomes `expired`, lazily, under the company lock.
  - "The expiry keeps running during a suspension, with no pause (owner decision, 2026-12-07)."
  - "After fulfilment, the invitation's expiry governs. If the invitation expires unaccepted, the request becomes `void`."
- **[Approved]** ADR-008 Amendment 11 (`.project/decisions/ADR-008-rbac-and-tenant-isolation.md`) records that the expiry keeps running during a suspension, and that fulfilment during a suspension is allowed only for a request filed before it.
- **[Fact]** Section 11.12 C refuses to re-issue an invitation while the user holds a grant with `bootstrap_second_admin` provenance: "Those use only 11.10 and 11.11." v16 has no function that re-issues a second-admin invitation.

### 2.2 Proposal and its consequences

**[Recommendation]** `second_admin_request_seconds` = **604,800 seconds (7 days)**.

**[Analysis]** Each consequence in the brief, checked against v16:

| Consequence in the brief | v16 position | Conflict? |
| --- | --- | --- |
| The request expires seven calendar days after creation | True while the request is `open`. Once fulfilled, the request no longer expires on day 7: "the invitation's expiry governs", and the request becomes `void` if the invitation expires (11.12 G). The total can therefore reach 7 days plus the invitation's lifetime | **Partial conflict**, see 2.3 (1) |
| The expiry keeps running while the company is suspended | 11.12 G, ADR-008 Amendment 11 | None |
| An expired request cannot be fulfilled | 11.11: fulfilment requires "open and unexpired" | None |
| Re-issuing the invitation does not reset or extend the request's expiry | Consistent, and v16 goes further: no re-issue path exists for a second-admin invitation (11.12 C) | None |
| An expired request needs a new request and fresh eligibility checks | 11.11 and 11.12 G: a new request is allowed when exactly one active admin-equivalent user exists and no `open` or `fulfilled` request; every cycle is independent | None |
| Fulfilment and acceptance follow the existing v16 checks | 11.11, 11.12 G, 11.17 | None |

### 2.3 Conflicts and gaps to resolve, not resolved here

1. **Expiry after fulfilment** (`docs/security/TENANT_CONTEXT_DESIGN.md` 11.12 G, "Expiry").
   - The 7-day value bounds only the `open` stage.
   - The owner should confirm that "expires seven days after creation" means "must be **fulfilled** within seven days of creation", with acceptance then bounded by the invitation's own expiry.
   - If the owner instead wants acceptance also bounded by day 7, that is a change to frozen 11.12 G, and needs an explicit decision.
2. **[Missing] Lifetime of the second admin's invitation** (11.11, "Fulfilment").
   - Step 4 says only "creates the invitation and puts the token in the mailer outbox". It does not name the parameter that sets the invitation's expiry.
   - The first-admin re-issue uses `invitation_max_seconds` (11.10), and that parameter is also undecided under D21.
   - Implementation needs this stated. I report it and do not fill it in.
3. **Calendar days or elapsed time.**
   - The parameter holds seconds, so "7 days" means 168 elapsed hours. It is not seven calendar days in the company's time zone (`tenants.timezone`).
   - The two differ only where daylight saving applies.
   - The owner should confirm that elapsed time is meant.

**[Fact]** The other D21 keys remain undecided (section 10): `assertion_max_seconds` (60 proposed), `two_step_challenge_seconds`, `password_reset_seconds`, `first_admin_reissue_min_seconds`, `email_verification_seconds` and `invitation_max_seconds`. This brief asked only about `second_admin_request_seconds`.

**[Fact]** Correction to my closure report: tests do **not** need approved D21 values. Section 10 says "Tests insert synthetic parameter values and remove them afterwards." Approved values are needed before any environment runs the functions for real.

## 3. D7: numeric API rate limits

### 3.1 Exact definition

- **[Approved] Owner instruction D7** (Prompt 06 decisions, given in the owner's message in this session; not yet written to `.project/BUSINESS_RULE_DECISIONS.md`, which is a pending Prompt 06 deliverable):
  - "Ask me to approve concrete proposed values before implementing enforcement."
  - Prepare a table for all seven policies with: policy name, authenticated or anonymous scope, per-user and per-IP considerations, window, request limit, burst allowance, `Retry-After` behaviour, and distributed deployment implications.
  - "Do not invent or enforce unapproved values."
- **[Fact]** `docs/api/README.md` section 4:
  - There are seven policies and a `429` response with `Retry-After`, `RateLimit` and `RateLimit-Policy` headers.
  - "No numeric limit is approved"; each policy is `status: pending-owner-approval`; the contract check rejects any numeric field until approval.
  - "The sign-in lockout and two-step lock values are already approved separately (BR-SEC-001)."
- **[Fact]** The policies and their descriptions are in `openapi/src/openapi.yaml`, `x-acube-rate-limit-policies`. Each operation names its policy with `x-acube-rate-limit` in `openapi/src/paths/*.yaml`.
- **[Fact]** ADR-008 Amendment 10 item 6, and design 11.17 "Limits": suspension requests get "no numeric limit beyond the D7 API limits".
- **[Fact]** `SECURITY_CONTROLS.md` section 4 lists "D7 rate-limit values for approval" as not yet written.

D7 is the API-layer request limit. D22 (section 4 below) is the platform admin account's lockout and session values in the database. They are separate decisions.

### 3.2 Scope and coverage

**[Fact]**

| Policy | Contract description | Example operations (contract) | Caller |
| --- | --- | --- | --- |
| `sign-in` | "Password and Google sign-in, per client address and per identifier. Account lockout itself is BR-SEC-001." | `signIn`, `startGoogleSignIn`, `completeGoogleSignIn`, `platformSignIn` | Anonymous |
| `two-step` | "Two-step codes and enrolment. The 3-attempt lock is BR-SEC-001." | `verifyTwoStep`, `verifyPlatformTwoStep`, platform TOTP enrolment and recovery-code regeneration | Challenge session or session |
| `credential-recovery` | "Password reset, invitations and password changes." | `requestPasswordReset`, `confirmPasswordReset`, `inspectInvitation`, `acceptInvitation` | Anonymous (token holder) |
| `standard-read` | "Ordinary reads, per session." | List and get operations | Authenticated |
| `standard-write` | "Ordinary changes, per session." | Create, update, suspend and similar | Authenticated |
| `upload` | "Starting and completing uploads." | Document uploads | Authenticated |
| `export` | "Background exports." | For example the audit export | Authenticated |

- **[Fact]** ADR-007 "Session and lockout defaults": account lockout is 5 failed attempts in 15 minutes, locking for 15 minutes, "plus a rate limit per IP address".
- **[Fact]** ADR-012: "The web and API scale horizontally".
- **[Fact]** ADR-009: no Redis.

### 3.3 Proposal

**[Recommendation] for the three identity policies.** Their objective is clear from the sources: to complement the approved BR-SEC-001 account lockout by limiting spraying across many accounts from one address, limiting Argon2id work, and limiting token-guessing noise. These are starting values for approval.

| Policy | Counting key | Limit and window | What counts | Burst | At the limit |
| --- | --- | --- | --- | --- | --- |
| `sign-in` (password) | Client IP | 30 **failed** attempts per 15 minutes | Failures only, so an office behind one shared address is not blocked by successful sign-ins | None beyond the window | `429` with `Retry-After` (seconds until the window frees), and the same generic body for every account. Refused requests do no Argon2id work and do not count toward the account lockout |
| `sign-in` (password) | Identifier | 10 attempts per 15 minutes | Every attempt | None | As above. The account lockout (5 failures) stays the primary control |
| `sign-in` (Google start and complete) | Client IP | 30 requests per 15 minutes | Every request | None | As above |
| `two-step` | Client IP | 30 failed codes per 15 minutes | Failures only | None | `429` with `Retry-After`. The per-account 3-attempt, 15-minute lock (BR-SEC-001) stays primary |
| `two-step` (enrolment, recovery-code regeneration) | Session | 10 per hour | Every request | None | `429` with `Retry-After` |
| `credential-recovery` (request a reset) | Identifier, and client IP | 3 per hour per identifier; 10 per hour per IP | Every request (responses are identical whether or not the account exists) | None | Still returns the generic "if the account exists…" response, but sends no email. A `429` here would reveal nothing, but staying generic is consistent with 11.6 |
| `credential-recovery` (confirm reset, inspect or accept invitation) | Client IP | 10 failed per 15 minutes | Failures only | None | `429` with `Retry-After` |

Reset and expiry: windows roll and counters expire with the window. There is no manual reset path, and the account lockout (BR-SEC-001) has its own expiry.

**[Missing] for `standard-read`, `standard-write`, `upload` and `export`.** I cannot responsibly recommend numbers from the sources. These are needed:

1. The expected request rate per user. The approved screens in `docs/reference/design/` issue several reads per page; there is no measured or estimated volume.
2. Bulk operations, such as onboarding many employees or invitations at once. Their volume decides whether `standard-write` per session is safe.
3. **D8** (file limits) and **D11** (export limits), both still to be written (`SECURITY_CONTROLS.md` section 4). The `upload` and `export` limits depend on them.
4. Which `credential-recovery` operations the "invitations and password changes" wording covers beyond those listed in the contract.

**[Missing] for enforcement of any D7 policy.** This is not needed for the values, but is needed before Prompt 07 enforces them:

- **Shared counters.** The API scales horizontally (ADR-012), and there is no Redis (ADR-009). Counters kept per instance would multiply every limit by the number of instances. The shared store (a PostgreSQL table, or limits at the load balancer) is undecided.
- **Client address.** Requests pass load balancer → Next.js → API (`docs/architecture/DEPLOYMENT_TOPOLOGY.md`). Which forwarded-address header the API trusts is undecided. Without that, "per IP" counts the web server.
- **Concurrency.** Counters must be atomic under concurrent requests. Otherwise a parallel burst can pass the limit; the sources do not specify how.
- **Operations not yet in the contract.** Containment requests, suspension requests, the platform suspension-request list and its action and dismiss operations, and clearance-attempt cancellation are not yet in the contract (`.project/ROADMAP.md` section 4). They need a policy when they are added in Prompt 07.

## 4. D22: sign-in and session values for platform admins

### 4.1 Exact definition

- **[Fact]** Section 10 lists seven keys for "Sign-in and session limits for platform admins", with status "BR-SEC-001 values proposed for platform admins; owner decision D22":
  - `platform_lockout_threshold`, `platform_lockout_window_minutes`, `platform_lockout_minutes`;
  - `platform_otp_max_attempts`, `platform_otp_lock_minutes`;
  - `platform_idle_minutes`, `platform_absolute_hours`.
- **[Fact]** Purpose: platform admins have no `organization_settings`, so their values live in the owner-only `app.security_parameters`, which ships empty (section 10). No organization can change them.
- **[Fact]** Functions that use the keys (11.3):
  - `platform_record_sign_in_failure` "increments the counter and applies the platform lockout parameters";
  - `platform_sign_in` "resets the counter";
  - `platform_record_two_step_failure` "applies the platform two-step lock";
  - `platform_complete_two_step_recovery`: wrong codes count toward the lock;
  - every platform function checks that "both its idle and absolute expiries are in the future".
- **[Approved]** BR-SEC-001 (`.project/BUSINESS_RULE_DECISIONS.md`, and ADR-007): 5 failures in 15 minutes lock for 15 minutes; one-time codes allow 3 attempts, then a 15-minute lock; idle timeout 30 minutes for privileged roles; absolute session 12 hours; no "keep me signed in" for privileged roles.

### 4.2 Proposal

**[Recommendation]** Apply the approved BR-SEC-001 privileged-role values, as section 10 already proposes:

| Key | Value | Counting identity | What counts | At the limit, and recovery |
| --- | --- | --- | --- | --- |
| `platform_lockout_threshold` | 5 | Platform admin account | Failed password attempts. A successful sign-in resets the counter | Password sign-in is refused for `platform_lockout_minutes`. The lock expires; v16 lists no unlock function for platform admins |
| `platform_lockout_window_minutes` | 15 | Same | Failures within the window | |
| `platform_lockout_minutes` | 15 | Same | | |
| `platform_otp_max_attempts` | 3 | Platform admin, at two-step | Wrong codes and wrong recovery codes | Two-step is locked for `platform_otp_lock_minutes` |
| `platform_otp_lock_minutes` | 15 | Same | | |
| `platform_idle_minutes` | 30 | Platform session | Inactivity | The session is invalid; the admin signs in again, with two-step |
| `platform_absolute_hours` | 12 | Platform session | Since creation | Same |

**[Analysis]**

- **Abuse prevented:** password guessing and code guessing against platform admin accounts.
- **Interactions:**
  - `platformSignIn` also falls under the D7 `sign-in` policy.
  - Anyone who knows a platform admin's email can trigger the lockout by sending wrong passwords. That is denial of service, not access, and the per-IP D7 limit reduces it.
  - v16 defines no trusted-device or "keep me signed in" key for platform admins, so neither exists for them. This package adds neither.
- **[Missing] Concurrency:** v16 does not state how concurrent failures update the platform counter. A row lock in the function is the expected behaviour, and implementation tests must prove it. Implementation verification is required.

## 5. Residual risks: evidence and assessment

**[Fact]** Every entry below comes from `.project/security/SECURITY_FINDINGS.md`, section "Residual risks (design freeze, 2026-12-07)". For every entry, the register records:

- **Owner:** "Product owner".
- **Review date:** "2027-03-06 (proposed)".
- **Status:** "Acceptance pending".

The register's preface says the product owner owns them until the owner assigns a security role (D15).

**[Missing] for all five:**

- The register records **no likelihood or impact rating**.
- `docs/security/INCIDENT_RESPONSE.md` does not exist yet.
- The D14 security-event design is not written (`SECURITY_CONTROLS.md` section 4).

So any detection or response beyond audit and notifications is not yet documented. None of the mitigations is implemented; all are **designed only**.

### R-DEL-1: one person holding two accounts

**[Fact]** Recorded evidence:

- **Risk:** "The database enforces distinct accounts, not distinct people" (design 11.7, the single authoritative statement; also 11.12 J).
- **Threat actor:** one person who controls two admin-equivalent accounts.
- **Scenario:** in the second-admin bootstrap, a sole admin names an email they control. "The platform admin who fulfils the request is the only second party, and the email comparison is the only identity check."
- **Assets and boundary:** organization administration and two-person approval; tenant boundary 4.
- **Mitigation:** distinct-account rules, the email comparison, audit in both logs, and notifications to admins. These are detective controls.
- **Residual exposure (register):** "A person who controls two admin-equivalent accounts, or deceives the platform admin."

**[Analysis]**

- **Bounded?** Yes. The exposure is limited to one company, and to someone who already holds admin rights or deceives the platform.
- **Mitigations proven?** No. They are designed, and the audit and notification records are the evidence that must exist.
- **Evidence needed in implementation:** P22, P23 and P25 to P28 (approval and bootstrap), and the audit rows in both logs.
- **If it materializes:** one person satisfies two-person approval inside one company and can grant admin-equivalent or sensitive rights there. No cross-company effect.
- **Review date:** appropriate.

### R-DB10-1: the API process is compromised

**[Fact]** Recorded evidence:

- **Risk:** design section 2: "Remote code execution in the API, or theft of its memory or secrets, yields the assertion key and live cookies. The signed assertion does not remove this risk."
- **Register mitigation:** "Short assertion lifetime (D21), database-side checks, key rotation, incident response."
- **Design 9.4:** on a suspected leak, "retire the key at once, and revoke sessions created since the suspected leak".
- **ADR-012:** secrets come from a secrets manager; the API is on a private network.
- **[Missing]**
  - likelihood and impact;
  - how and where the API holds the key at run time beyond "secrets manager";
  - detection signals;
  - the incident procedure (INCIDENT_RESPONSE.md is not yet written).

**[Analysis] Consequences of full compromise.** An attacker with code execution in the API, or its secrets, holds the HMAC assertion key and the credentials of `acube_app`, `acube_auth` and `acube_platform`. Note in particular:

- **Signed assertions.** The attacker can mint valid assertions for any `sub`, `amr`, `purpose` and `ctx`.
  - `assertion_max_seconds` limits how long one assertion lives, not how many can be minted.
  - Single use (`consumed_assertions`) stops replay, not minting.
- **Tenant binding.** The binding functions accept a freshly minted sign-in assertion. The attacker can therefore create sessions for **any user of any company** and bind transactions to any company in turn.
  - Each transaction is still bound to one company, but that no longer protects anything once the attacker can impersonate users of every company.
  - Cross-tenant isolation is **lost** for this attacker.
- **Credential protection.**
  - The attacker can pass two-step for any user by minting `two_step` assertions.
  - They can read Argon2id hashes through `find_sign_in_account` (R-DB10-3) for offline cracking.
  - They see live cookies and tokens in transit.
  - Platform admins can be impersonated the same way, using `platform_sign_in` and `platform_two_step` assertions.
- **Approvals.** Two-person approval can be satisfied by impersonating two admins.
- **Recovery restrictions.** Clearance needs `cv` values that match the stored credential epochs. A minted assertion can carry those values whenever the stored epochs are still at or below the baseline, so the attacker can clear restrictions for such users. They cannot change the stored epochs themselves.

**[Analysis] What still holds against a compromised API, and what does not.**

| Control | Against SQL injection, or a stolen database role without the key | Against full compromise of the API (key held) |
| --- | --- | --- |
| G1, G2, G3: binding decided by owner functions, single binding | **Protects.** Cannot switch company (fixes DB-10) | Does not protect. Valid assertions can be minted |
| G7: two-step only after a database-checked verification | Protects | Does not protect. `two_step` assertions can be minted |
| G6: credentials written only through functions | Protects | Partly protects. Changes stay function-shaped and audited, but can be made as any user |
| G9 and D2: `acube_platform` has no table privileges | Protects | Still limits the platform role to platform functions. Tenant data is reached by impersonating tenant users instead |
| Append-only audit | Protects | **Still holds.** The attacker cannot delete events, but events name the impersonated users, so attribution is misleading |
| Stored credential epochs, D-3 (last admin) and request lifecycle triggers | Protect | Still hold as database invariants. They limit some outcomes, not access |
| Assertion lifetime and single use | Protect against replay | Do not prevent minting |
| Key retirement and session revocation (9.4) | — | Response only, after detection |

**[Analysis] Assessment.**

- **Bounded?** No. The exposure is the whole platform: every company and every account, until the key is retired and the process is rebuilt. Impact is Critical. Likelihood depends on API hardening, dependencies and hosting, none of which this package assesses.
- **Mitigations proven?** No. Every listed mitigation is designed or procedural, and the incident procedure does not exist yet.
- **Evidence needed:**
  - key handling and rotation tests (P-series key tests, and the 9.4 rotation procedure exercised);
  - the Prompt 07 static check that only the identity package can sign;
  - `INCIDENT_RESPONSE.md`, with a key-compromise playbook;
  - D14 security events able to detect unusual assertion volume.
- **If it materializes:** a platform-wide breach of tenant data and credentials, with misleading audit attribution, until the key is retired, the sessions revoked and passwords possibly reset.
- **Review date.** 2027-03-06 is appropriate only if it falls before any production use. I recommend the owner also tie this risk to the production-readiness gate. It should not be accepted for production before the incident response plan and the Prompt 07 signer controls exist.

### R-DEL-2: a user tricked into choosing an address the recoverer controls

**[Fact]** Recorded evidence:

- **Risk:** this defeats the email step of clearance (design 11.17; THREAT_MODEL.md section 6).
- **Threat actor:** a restricted recoverer using social engineering.
- **Asset:** the recovered account, and the clearance of its restrictions.
- **Mitigation:** a pre-baseline sign-in and a pre-baseline `reauth` are still required; audit; admin notifications.
- **Exposure:** "Social engineering of a recovered user."

**[Analysis]**

- **Bounded?** Yes: one account, and the user must take part.
- **Mitigations proven?** Designed only. P33 and P34 provide the evidence.
- **If it materializes:** the recoverer controls the email of an account that is no longer restricted for them. That enables later email-based actions, such as a password reset.
- **Review date:** appropriate.

### R-DEL-3: a user stays restricted after changing their own credentials

**[Fact]** Recorded evidence:

- **Risk:** a user can stay restricted indefinitely after a self-service password reset or a TOTP re-enrolment, because the new credential is newer than the baseline, or when they hold no baseline credentials. Sources: design 11.17 "Documented consequences"; ADR-008 Amendment 6.
- **Mitigation:** the behaviour is documented; restricted actors lose only powers aimed at that one user; "Any future recovery process for that case needs a separate owner decision."

**[Analysis]**

- **Bounded?** Yes. This is availability for one user, and administration of that user by the recoverers. It is not a confidentiality risk.
- **Mitigations proven?** Designed only (P32, P34).
- **Dependency:** there is no recovery process for this case. That is a deliberate deferral, needing an owner decision if wanted.
- **Review date:** appropriate.

### R-DEL-4: delays to clearance

**[Fact]** Recorded evidence:

- **Risk:** clearance can be delayed by lockouts caused by outsiders (R-DB10-4), by repeated Step A cycling, or by suspension, which forces a restart.
- **Exposure:** "Availability of clearance only; no restriction is cleared or transferred."
- **Mitigation:** unlocking is immediate; attempts expire; cycling is audited and notified (11.17).

**[Analysis]**

- **Bounded?** Yes; availability only.
- **Mitigations proven?** Designed only (P35 to P37).
- **Review date:** appropriate.

## 6. Dev-dependency exception

**[Fact]** What the records show:

- **Eight advisories, each listed individually** in `osv-scanner.toml` with its GHSA ID, package, version, severity and use:
  - two for `flatted` 3.3.3 (high);
  - `zod` 4.4.3 (high);
  - two for `picomatch` 2.3.1 (one high, one moderate);
  - two for `minimatch` 10.2.6 (moderate);
  - `@humanfs/node` 0.16.7 (moderate).

  That is 4 high and 4 moderate, the same counts as F-11 in the findings register and `.project/security/2026-12-02-nextjs-remediation.md`, "Remaining advisories".
- **Expiry.** Each entry has `ignoreUntil = 2027-03-06`.
- **Not resolved.** F-11 has status "Open; exception proposed". The remediation report says the advisories "remain". The exception records accepted advisories; it does not fix them.
- **Production and development audits are kept apart.** The remediation report records `pnpm audit --prod` as "Passed, no known vulnerabilities" on 2026-12-02. The development advisories are listed separately. The bundled `cross-spawn` (F-13) is a separate production exception, which that audit cannot detect. Nothing was re-run for this package.
- **Reassessment before expiry.** The `osv-scanner.toml` header says: "after it, the security workflow fails until each advisory is fixed or re-accepted". That workflow (`.github/workflows/security.yml`) is not yet written, so this is designed, not in force.

**[Fact] Discrepancy with the brief.** The brief calls the 2027-03-06 expiry previously approved. The repository says otherwise:

- Gate 1 approved exception 2, "8 development advisories remain", **without** an expiry: `2026-12-02-nextjs-remediation.md`, "Accepted security exceptions".
- The `osv-scanner.toml` header calls 2027-03-06 "the PROPOSED review date awaiting owner approval (D20)".
- F-11 says "(proposed, needs the owner's approval)".

I have changed neither. If the owner approved 2027-03-06 somewhere I have no record of, the two files need updating once the owner confirms. Otherwise, approving it is listed in section 8.

## 7. Implementation prerequisites (report only)

**[Fact]** Already documented (design sections 14 and 15, `.project/ROADMAP.md` section 4, AGENTS.md):

- **Order of work** (design section 14): write the attack tests and record that they succeed today; write the migration; re-run the tests, which must then fail as attacks while the positive tests pass.
- **Migrations:** 00008 (binding and credentials) and 00009 (delegation and approval), each with its own tests, roughly 2,200 lines with their `Down` sections.
- **Tests:** P1 to P37 in five new test files plus rewritten existing files, roughly 380 to 450 assertions. That estimate predates P35 to P37 and is likely low.
- **Concurrency:** concurrency-sensitive tests use two connections. Examples in the P table: P32 to P37 races, acceptance, approval against clearance, and suspension against clearance.
- **Static checks:** `db/scripts/check-permission-codes.mjs` (catalogue against contract), and the `check-queries.mjs` static check that `ListUserGrants` filters `grant_kind = 'use'`.
- **Other changes:** `roles.sql` (`acube_auth`), `database.sql`, `test.sh` and sqlc updates (design section 15).
- **Attack baseline:** `db/security/run-attack-baseline.sh` currently shows all 15 attacks succeeding. After remediation, every one must fail.
- **Reviews:** independent implementation reviews by Codex and the database/security reviewer (AGENTS.md "Review").
- **Findings stay open:** Critical and High findings remain open until tests or repository evidence prove the fix (SECURITY_FINDINGS.md "Closing rule").
- **Prompt 07 obligations** (ROADMAP section 4) follow: `bind_session` first; the signer in the identity package; the mailer and outbox; contract operations; HTTP-level tests.

**[Analysis] Prerequisites genuinely missing from the frozen design.**

1. **The second admin's invitation lifetime** is not named in 11.11 (section 2.3 (2)). Migration 00009 cannot implement fulfilment without it.
2. **Unclear semantics of the D21 proposal after fulfilment** (section 2.3 (1)). This affects how `second_admin_request_seconds` is described, not the schema.

Not missing for 00008 and 00009, but missing for enforcement in Prompt 07: D7's shared counter store and its client-address trust rule (section 3.3). I add no other requirement.

## 8. Decisions for the product owner

| # | Decision | Recommendation | Reference |
| --- | --- | --- | --- |
| 1 | `second_admin_request_seconds` | 604,800 seconds (7 days, elapsed time) | 2.2 |
| 2 | Confirm that the 7 days bounds fulfilment, with acceptance bounded by the invitation's expiry as in frozen 11.12 G | Confirm | 2.3 (1) |
| 3 | Which lifetime the second admin's invitation uses (for example `invitation_max_seconds`), and that parameter's value | Owner to decide; not proposed here | 2.3 (2) |
| 4 | The other D21 lifetimes | Not asked in this brief; still pending | Design section 10 |
| 5 | D7 values for `sign-in`, `two-step` and `credential-recovery` | The table in 3.3 | 3.3 |
| 6 | Information for D7 `standard-read`, `standard-write`, `upload` and `export`: usage volumes, bulk-operation sizes, D8 and D11 | Provide the information; values then follow | 3.3 |
| 7 | D7 enforcement design: shared counter store, trusted client-address header | Prompt 07 design item | 3.3 |
| 8 | D22 values | The BR-SEC-001 privileged values in 4.2 | 4.2 |
| 9 | Accept or reject R-DEL-1, R-DEL-2, R-DEL-3, R-DEL-4 | Owner decision; evidence in section 5 | 5 |
| 10 | Accept or reject R-DB10-1 | Owner decision. Analysis: do not accept for production before the incident response plan and the Prompt 07 signer controls exist | 5 |
| 11 | Approve the dev-dependency exception expiry, 2027-03-06 (recorded as proposed, not approved) | Owner decision | 6 |

## 9. Confirmation

For this task:

- I created only this file.
- I made no change to the design documents, the ADRs, the findings register, the contract, migrations, application code, tests or the database.
- I ran no tests, scanners or migrations.
- I made no commit, push, merge, fetch or branch switch. `master` and `develop` are untouched.

The Git state before and after is in the accompanying report to the owner.
