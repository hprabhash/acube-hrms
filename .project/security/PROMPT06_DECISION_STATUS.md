# Prompt 06: decision status after the product owner's review

- **Date:** 2026-12-07
- **Branch:** `security/threat-model` (not committed)
- **Follows:** `.project/security/PROMPT06_FINAL_DECISIONS_PACKAGE.md`
- **Design:** v16, frozen. This report does not change it.

**Where approvals are recorded.** The approvals below are recorded **only in this report**. They are not yet written to:

- `docs/security/TENANT_CONTEXT_DESIGN.md` section 10, the parameter status column;
- `.project/BUSINESS_RULE_DECISIONS.md`;
- `app.security_parameters`, which ships empty and is populated by an owner-run step after implementation.

Writing them into those records needs the owner's instruction. Unapproved values appear nowhere except as labelled proposals in this report and in the earlier package.

**Findings.** Critical and High findings stay open until tests or repository evidence prove the controls: DB-10, F-01 to F-05, F-07, the database part of F-06, and F-11 (`.project/security/SECURITY_FINDINGS.md`).

## 1. Approved by the product owner (2026-12-07)

| # | Decision | Approved value or rule | v16 parameter or reference |
| --- | --- | --- | --- |
| A1 | D21: second-admin request fulfilment lifetime | 604,800 seconds (168 elapsed hours) | `second_admin_request_seconds` (section 10; 11.11) |
| A2 | Meaning of A1 | Limits only the time available for platform fulfilment. It does not govern acceptance; the invitation's own expiry controls acceptance after fulfilment | Consistent with frozen 11.12 G ("After fulfilment, the invitation's expiry governs") |
| A3 | D22: platform admin values | Lockout after 5 failures within 15 minutes; lockout 15 minutes; 3 two-step code attempts; two-step lock 15 minutes; idle timeout 30 minutes; absolute session 12 hours | `platform_lockout_threshold` = 5, `platform_lockout_window_minutes` = 15, `platform_lockout_minutes` = 15, `platform_otp_max_attempts` = 3, `platform_otp_lock_minutes` = 15, `platform_idle_minutes` = 30, `platform_absolute_hours` = 12 (section 10) |
| A4 | D7 enforcement design | Shared counters across all API servers; no per-process, in-memory counters | Prompt 07 obligation |
| A5 | Client address for D7 | Prompt 07 must explicitly define trusted-proxy handling for client IP addresses. Client-supplied forwarding headers are never trusted blindly | Prompt 07 obligation |

A4 and A5 approve rules, not numbers. They do not approve any D7 limit.

## 2. Still pending

| # | Item | Status |
| --- | --- | --- |
| P1 | Lifetime of the second admin's invitation | Separate, unresolved parameter. Proposal in section 3 |
| P2 | Other D21 lifetimes: `assertion_max_seconds` (60 proposed), `two_step_challenge_seconds`, `password_reset_seconds`, `first_admin_reissue_min_seconds`, `email_verification_seconds`, `invitation_max_seconds` | Pending. No values approved |
| P3 | D7 values for `sign-in`, `two-step` and `credential-recovery` | Pending the owner's review of the exact values. They are proposed in the decisions package, section 3.3, and are **not** approved |
| P4 | D7 for `standard-read`, `standard-write`, `upload` and `export` | No numeric limits until expected usage, bulk-operation sizes, D8 file limits and D11 export limits are established |
| P5 | R-DEL-1 to R-DEL-4 | Neither accepted nor rejected. Each is presented separately in section 4 |
| P6 | R-DB10-1 | **Not accepted for production.** Acceptance is deferred until the Prompt 07 signing controls are implemented and independently verified, and an incident response plan exists and has been tested |
| P7 | Dev-dependency exception expiry, 2027-03-06 | **Not approved.** It stays proposed, pending a separate decision. `osv-scanner.toml` and F-11 already record it as proposed, so no file change is needed |

## 3. Proposal: the second admin's invitation lifetime (P1)

### 3.1 What v16 says (frozen)

- **11.11, fulfilment step 4:** the platform function "creates the invitation and puts the token in the mailer outbox". It names no lifetime parameter.
- **11.12 G:** after fulfilment, the invitation's expiry governs acceptance. If the invitation expires unaccepted, the request becomes `void`.
- **11.12 C:** an invitation cannot be re-issued while the user holds a grant with `bootstrap_second_admin` provenance. No re-issue path exists.
- **11.11, acceptance:** acceptance is refused while the company is suspended (11.17). It re-checks that the requester is still the only active admin-equivalent user, that the recipient matches, and that the `org_admin` role is unchanged. It also re-checks that the fulfilling platform admin is still active, and that the authorization record is unused.
- **Section 10:** `invitation_max_seconds` ("Longest invitation lifetime an admin may set") is a different parameter, for ordinary invitations, and is still pending. The owner directed that this lifetime is not to be inferred from the 7-day fulfilment lifetime.

### 3.2 Proposal (awaiting approval)

1. **A dedicated parameter.** Name it `second_admin_invitation_seconds`, separate from `invitation_max_seconds` and `second_admin_request_seconds`. Naming the key in 11.11 is a wording change to the frozen design; it is made only with the owner's authorization, at implementation.
2. **Value: 259,200 seconds (72 elapsed hours).**
   - The token is a bearer credential that leads to `org_admin` in a company's bootstrap, so a short exposure suits it.
   - The recipient was chosen by the requester and expects the email.
   - 72 hours covers an invitation fulfilled on a Friday until Monday evening.

### 3.3 How the expiry behaves under this proposal

- **When it starts.** At fulfilment, when the invitation is created. It does not start when the request is created, and it is independent of the 7-day fulfilment lifetime (A2).
- **How it is measured.** Elapsed time, in seconds. It does not follow calendar days or the company's time zone.
- **During suspension.** It keeps running, with no pause, consistent with the owner's no-pause decision for the request (ADR-008 Amendment 11). Acceptance is refused during a suspension. A suspension longer than the remaining lifetime therefore lets the invitation expire, and a new request is needed after reactivation. **This point needs the owner's confirmation**, because v16 states the no-pause rule only for the request.
- **On expiry.** The invitation can no longer be used, and the request becomes `void` (11.12 G). The bootstrap authorization record can never be reused.
- **No extension.** It cannot be re-issued or extended (11.12 C). Recovery needs a new second-admin request, which goes through the fresh eligibility checks, the platform fulfilment and a new authorization record.
- **Acceptance inside the lifetime.** Every v16 acceptance check still applies. If any check fails, the account is activated, but the `org_admin` grant waits for ordinary approval (11.11).

### 3.4 Gap found while preparing this proposal (reported, not resolved)

**[Analysis]** v16 does not say what happens to the **invited user created at fulfilment** when the invitation expires unaccepted. That user is in status `invited`, holding the `org_admin` grant with `bootstrap_second_admin` provenance (11.11, fulfilment steps 1 and 2).

Two consequences follow from the frozen text:

- A new second-admin request for the **same email** returns the generic "taken email" error (11.11, "Request").
- That user's invitation cannot be re-issued, because the bootstrap-provenance grant blocks it (11.12 C).

So after an expiry, the same person cannot be invited again through the bootstrap. Only a different email works.

Whether this is intended, or needs a rule for the expired invitee, is a question for the owner. It affects migration 00009 (fulfilment and expiry). It does not affect the 72-hour value itself. Sources: `docs/security/TENANT_CONTEXT_DESIGN.md` 11.11 ("Request", "Fulfilment") and 11.12 C and G.

## 4. Residual risks, each for a separate decision (P5)

The full evidence is in the decisions package, section 5. None of the mitigations is implemented. For all four:

- **Owner:** "Product owner".
- **Proposed review date:** 2027-03-06.
- **Status:** acceptance pending.
- **Not recorded:** likelihood and impact.

Each needs its own decision: accept, reject, or defer.

| Risk | Statement (source) | Exposure | Mitigation (designed) | Evidence still needed | Decision |
| --- | --- | --- | --- | --- | --- |
| **R-DEL-1** | One person holding two accounts defeats two-person approval and the bootstrap's distinctness check. The database enforces distinct accounts, not distinct people (design 11.7) | One company; needs someone who already holds admin rights, or who deceives the platform admin | Distinct-account rules, email comparison, audit in both logs, notifications to admins | P22, P23, P25 to P28; audit rows in both logs | **Pending** |
| **R-DEL-2** | A real user tricked into choosing an address the recoverer controls defeats the email step of clearance (design 11.17) | One account; the user must take part | Pre-baseline sign-in and pre-baseline `reauth` still required; audit; notifications | P33, P34 | **Pending** |
| **R-DEL-3** | A user can stay restricted indefinitely after changing their own credentials, or when they no longer hold their original ones (design 11.17 "Documented consequences"; ADR-008 Amendment 6) | One user's availability, and their administration by the recoverers; no confidentiality impact | Documented; restricted actors lose only powers aimed at that user. Any future recovery process needs an owner decision | P32, P34 | **Pending** |
| **R-DEL-4** | Clearance can be delayed by lockouts caused by outsiders, by Step A cycling, or by suspension (design 11.17) | Availability of clearance only; no restriction is cleared or transferred | Immediate unlock; attempts expire; cycling audited and notified | P35 to P37 | **Pending** |

R-DB10-1 is recorded separately in P6 with the owner's conditions. This report does not change its entry in the findings register.

## 5. Decisions now open for the product owner

1. The second admin's invitation lifetime: dedicated parameter `second_admin_invitation_seconds` at 259,200 seconds (section 3.2).
2. Whether that invitation's expiry keeps running during a suspension (section 3.3).
3. What happens to the expired invitee, and whether the same email can be invited again (section 3.4).
4. The other D21 lifetimes (P2).
5. The exact D7 values for the three identity policies (P3).
6. Usage information for the remaining D7 policies (P4).
7. R-DEL-1, R-DEL-2, R-DEL-3 and R-DEL-4: one decision each (section 4).
8. The dev-dependency exception expiry (P7).
9. Whether to write approvals A1 to A5 into `.project/BUSINESS_RULE_DECISIONS.md`, the section 10 status column, and the Prompt 07 obligations in `.project/ROADMAP.md`.
10. Separately, authorization to implement.

## 6. Confirmation

For this task:

- I created only this file.
- I changed no design document, ADR, findings register, roadmap, contract, migration, application code or test.
- I ran no tests or scanners.
- I made no commit, push, merge, fetch or branch switch. `master` is untouched.

## Addendum 2026-12-10: recommended defaults approved

The owner approved "all the recommended defaults" on 2026-12-10. This applies to each pending item above that has a written recommended value. Sections 1 to 4 are unchanged; this addendum records the outcome.

| # | Item | Approved value | Applied |
| --- | --- | --- | --- |
| A6 | P2, `assertion_max_seconds` | 60 seconds | `db/security/install-approved-parameters.sql` (owner-run; DB test 38). Sign-in is no longer blocked on this value once it is installed |
| A7 | P1, the second admin's invitation lifetime | A dedicated `second_admin_invitation_seconds` = 259,200 seconds (72 elapsed hours), as proposed in section 3.2. The owner's approval authorises naming the key; v16 11.11 stays frozen and the name is recorded here | Same install script |
| A8 | P3, the D7 values for `sign-in`, `two-step` and `credential-recovery` | Exactly the table in the decisions package §3.3 | `docs/api/README.md` §4; contract `status: approved`; `apps/api/internal/platform/ratelimit`; migration 00011 (failure-only counting) |
| A9 | P7, the dev-dependency exception expiry | 2027-03-06 | `osv-scanner.toml` comment; F-11 |

**Still pending (no recommended value exists):**
- **P2:** `two_step_challenge_seconds`, `password_reset_seconds`, `first_admin_reissue_min_seconds`, `email_verification_seconds` and `invitation_max_seconds`. The functions that need them keep refusing.
- **P4:** the `standard-read`, `standard-write`, `upload` and `export` limits, and a rule for password changes.
- **P5:** R-DEL-1 to R-DEL-4. Accepting a residual risk is the owner's own decision; there is no default.
- **P6:** R-DB10-1 stays not accepted for production, as the owner directed.

## Addendum 2026-12-10 (2): answers given one by one

The owner asked for the remaining questions one at a time, each with a recommendation, and chose the recommended option every time. Sections 1 to 4 and the first addendum are unchanged.

| # | Question | Owner's answer (2026-12-10) |
| --- | --- | --- |
| A10 | `two_step_challenge_seconds` | 300 |
| A11 | `password_reset_seconds` | 3,600 |
| A12 | `invitation_max_seconds` | 604,800 |
| A13 | `email_verification_seconds` | 86,400 |
| A14 | `first_admin_reissue_min_seconds` | 3,600 |
| A15 | P09 proposal D-1 to D-7, and `job_token_seconds` | Approved; 3,600 |
| A16 | U-1, outbox claim protocol | Lease-based claim: `mailer_claim_next()` locks the oldest unsent row (SKIP LOCKED), sets a 300-second lease and counts the attempt; `mailer_mark_sent(id)` succeeds only while the lease is held and after provider confirmation; an expired lease may be reclaimed; after 5 attempts the row is marked failed; each row records its source (kind and source id) |
| A17 | U-14, password-reset outbox kind | Approved: kind `password_reset`, written only by `auth_request_password_reset` as v16 specifies |
| A18 | D7 P4 | `standard-read` 300/min, `standard-write` 60/min, `upload` 30/hour, `export` 10/hour, per session |
| A19 | Password-change rate limit | 5 wrong current passwords per 15 minutes per session (failures only) |
| A20 | D8 file limits | As proposed in SECURITY_CONTROLS §10 |
| A21 | D11 export limits | As proposed in SECURITY_CONTROLS §11 |
| A22 | R-DEL-1 to R-DEL-4 | Each accepted, with the mitigations recorded in the decision status §4 |
| A23 | Commits | Commit locally on `security/threat-model`, grouped by phase, no attribution; no push, no merge |

**Still pending:** nothing from this status report. R-DB10-1 remains not accepted for production, as directed. (It was not asked: the owner had already set the condition for revisiting it.)
