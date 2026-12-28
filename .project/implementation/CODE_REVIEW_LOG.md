# Code review log

Reviewer identity is stated for every entry. "Codex" means OpenAI Codex through the installed Claude Code plugin; "Claude self-review" is never an independent review.

| Date | Phase / unit | Reviewer | Scope | Findings | Resolution | Status |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-12-09 | P06-D / D1 | Codex (read-only, `task --fresh --effort high`) | 00009 D1 section and Down; test 18; fixture edits in tests 09, 11, 12, 14–16, two-connection, `test.sh`; `check-queries.mjs` rule; `ListUserGrants` | CX-D1-1 Medium: the version guard trusted a session-settable flag, so a caller with UPDATE on `roles` could forge a bump. CX-D1-2 Low: the catalogue test and static rule check text presence, not behaviour. No fixture weakening found; admin-equivalence, provenance, NULL `granted_by` guard, transition tables and Down judged faithful | CX-D1-1 fixed: guard also requires `pg_trigger_depth() >= 2`; new test forges the flag and expects `ACB04` (seen failing first). CX-D1-2 addressed: behaviour tests for `records_manage_covers` and `structure_manage_all` with a branch-limited `use` grant plus an all-branches `may_assign` grant; the static text rule is kept as an extra guard | Independently reviewed; findings resolved |
| 2026-12-09 | P06-D / D2 | Codex (read-only, `task --fresh --effort high`) | 00009 D2 section and teardown, D1 `admin_equivalent_without` change; test 19; two-connection race; edits to tests 09, 10, 14, 16, 18; `check-audit-actions.mjs`; typed-result queries | **No findings** ("D2 is consistent with the stated design and proposal"). Note: the Codex run log shows only a few file reads, so this review is likely shallower than D1's; the D2 race and actor re-check were also validated by a mutation test | None required | Independently reviewed (limited depth noted) |
| 2026-12-09 | P06-D / D3 | Codex (read-only, `task --fresh --effort high`) | 00009 D3 section and teardown; `admin_equivalent_change`; test 20 | **CX-D3-1 (High, hedged):** Trigger C might miss a branch widening. *Assessed:* `grant_gains_sensitive` already treats a branch not covered, or all branches without an all-branches holding, as a gain; Codex itself said it needed confirming. Added tests (one branch → two, one → all, covered scope applies at once); they pass with no code change. **CX-D3-2 (Medium):** the requester re-check ignores two-step state. *Rejected:* v16 §11.7 lists the approval re-checks exactly, the requester is not acting, and the verified session was required when they requested (IMP-012). **CX-D3-3 (Medium):** the teardown does not restore D2's `is_protected_target`. *Invalid:* the teardown text is identical to D2's definition, which never had a pending-request clause | Tests added for CX-D3-1; nothing else | Independently reviewed |
| 2026-12-09 | P06-D / D4 | Codex (read-only, `task --fresh --effort high`) | 00009 D4 section and teardown; `admin_equivalent_change` edit arguments; `valid_decision_reason`; test 21; the concurrent-approval race | **CX-D4-1 (High):** the role-change invalidation helper filtered by `role_id` alone, so a permission change in one tenant could in principle invalidate another tenant's requests. *Assessed:* not exploitable, because `roles.id` is a global primary key and two tenants cannot share a role id. Applied anyway, as defence in depth and under the tenant-filter rule: the D3 and D4 helpers now filter by `(tenant_id, role_id)` pairs. Codex found nothing else on escalation, validation, locking, audit, immutability or teardown | Hardened; suite green | Independently reviewed |
| 2026-12-09 | P06-D / D5a | Codex (read-only, `task --fresh --effort high`) | 00009 D5a section and teardown; test 22 | **CX-D5a-1 (High):** an expired, unaccepted invitation occupies the unique slot, but revocation refuses it as `invitation_not_open`, so a later invitation would fail the index. *Assessed:* the revocation behaviour is what r5 B5 requires (expired → 409, no change), so it is kept. The slot problem is real for issuance, and D5b's issue and re-issue path revokes every unaccepted, unrevoked invitation, expired ones included (recorded in IMP-014, to be tested in D5b). Codex also noted the untested no-current-position case (test added) and that pre-existing duplicates would stop the index creation (recorded in IMP-014; no automatic data change) | Test added; obligation carried to D5b | Independently reviewed |
| 2026-12-09 | P06-D / D5b | Codex (read-only, `task --fresh --effort high`) | 00009 D5b section and teardown; tests 23 and `_mailer_key.sql` | **CX-D5b-1 (High):** `invitation_max_seconds` is not checked for a positive value. *Assessed:* not reachable, because `app.security_parameters.value` has `CHECK (value > 0)` (00008); no change. **CX-D5b-2 (Medium):** the test seam kept the raw token in a temporary table. *Assessed:* valid for test hygiene; the wrapper now keeps only the hash, a no-plaintext flag and whether the link opens. Codex found nothing on token leakage, authorization, enumeration, the index and races, the key store, validation, audit or teardown | Test changed; nothing else | Independently reviewed |
| 2026-12-09 | P06-D / D5c | Codex (read-only, `task --fresh --effort high`) | 00009 D5c section and teardown; skip-grant argument of the D3 trigger helpers; test 24 | **CX-D5c-1 (High):** two latent grants jointly admin-equivalent would both pass. *Assessed:* not correct; each grant is judged as the other grants without it against the other grants with it, so both raise Trigger A. A test now proves it (i11). **CX-D5c-2 (Medium):** a kept grant could rely on a grant with a higher ID that is removed later in the same pass. *Assessed:* valid; the pass now repeats until nothing is removed, with test i10 and mutation M4. **CX-D5c-3 (Medium):** an approved grant that fails D-4 and needs no approval now is removed without a replacement request. *Assessed:* intentional, recorded in IMP-016. **CX-D5c-4 (Medium):** a replacement request may name a requester who is no longer eligible. *Assessed:* kept as v16 §11.12 D states it; approval invalidates such a request; recorded in IMP-016. Codex found nothing on locking, audit, recipients, the bootstrap exception or teardown | Fixed (CX-D5c-2); tests added | Independently reviewed |
| 2026-12-09 | P06-D / D6a | Codex (read-only, `task --fresh --effort high`) | 00009 D6a section and teardown; first-admin block in `recheck_invitee_grants`; test 25 | **CX-D6a-1 (High):** org_admin's `may_assign` covers every tenant code, including sensitive ones. *Assessed:* this is matrix §5a. Sensitive grants still raise D3's approval triggers, and self-grants are refused (`delegation_self`); no change. **CX-D6a-2 (Medium):** if the invitee's email changes before acceptance, the bootstrap grant is refused. *Assessed:* intentional, failing closed per v16 §11.10 ("with the recorded email"); creation stores the same trimmed value in both places; recorded in IMP-017. **CX-D6a-3 (Low):** finance_viewer is sensitive but has no two-step flag. *Assessed:* BR-SEC-001 lists only org admin, HR and payroll; the two-step flag and the approval requirement are separate; no change. Codex found nothing on the platform session, the creation marker, atomicity, audit or teardown | No change; recorded | Independently reviewed |
| 2026-12-09 | P06-D / D6b | Codex (read-only, `task --fresh --effort high`) | 00009 D6b section and teardown; test 26 | **CX-D6b-1 (Low):** the notice payload is a placeholder until U-13 is decided. *Assessed:* already recorded as KL-12; the mailer must not deliver it as final content. Codex found nothing on token leakage, the §11.10 conditions, locking and races, the generic error, expired invitations, audit or teardown. It noted that concurrent re-issue and acceptance are not tested directly; both take the company lock first | No change (KL-12) | Independently reviewed |
| 2026-12-09 | P06-D / D6c | Codex (read-only, `task --fresh --effort high`) | 00009 D6c section and teardown; second-admin block in `recheck_invitee_grants`; D5b amendment; test 27 | **CX-D6c-1 (Medium):** lazy expiry is rolled back when the calling function then refuses. *Assessed:* intentional (IMP-019). PostgreSQL has no autonomous transaction, and every reader filters by `expires_at`, so an expired request is never acted on; recorded as KL-16 for a scheduled sweep. **CX-D6c-2 (Low):** the pending-account helper does not compare the account's email with the request's. *Assessed:* valid as defence in depth; the helper now takes the request email, with a test. Codex found no path to an org_admin grant without every acceptance check, and nothing on tenant isolation, locking, audit actors, platform rows, the outbox or teardown | Fixed (CX-D6c-2); KL-16 | Independently reviewed |
| 2026-12-09 | P06-D / D7a, D7b | Codex (read-only, `task --fresh --effort high`) | 00009 D7a and D7b sections and teardowns; tests 28, 29 and the changed test 19 assertion | **CX-D7-1 (Medium):** whether protection can be cleared while a grant approval is pending. *Assessed:* Codex itself found no bypass; the grant digest omits the triples by design, and approval of `clear_protection` re-checks that the target is not protected now (rights or a pending grant request); no change. **CX-D7-2 (Low):** lockout times are encoded in Unix seconds, so two values within one second collide. *Assessed:* this is v16 §11.16 E's encoding ("locked-until in Unix seconds"); recorded in IMP-021; no change. **CX-D7-3 (Low):** no delete triggers on `role_permissions` or `app.permission_codes`. *Assessed:* a deletion only removes rights and can never make a user newly protected, and the flag is never cleared by removal (§11.16 A); no change. **CX-D7-4 (Low):** the D7b teardown leaves `admin_set_user_status` for the D2 teardown to drop. *Assessed:* intentional; Down is a whole-migration local teardown, exercised by every `test.sh` run; no change. Codex found nothing on reactivation or flag clearing without approval, digest framing and the two variants, restriction rows and baselines, invalidation, lock order or approver rules | No change; recorded | Independently reviewed |
| 2026-12-09 | P06-D / D7c | Codex (read-only, `task --fresh --effort high`) | 00009 restricted-actor bars in the status, session, grant, grant-approval and role-change functions; D7c section and teardown; test 30 and the changed part of test 19 | **CX-D7c-1 (High):** `admin_set_user_status` never calls `app.is_restricted`, so a recoverer can disable the target. *Assessed:* not correct. Codex read the D2 body (line 506), which unit D7b replaces with `CREATE OR REPLACE`; the live D7b body has the bar. Test 30 asserts the refusal, and mutation M2 (removing the bar from the D7b body) makes it fail. The D2 comment already says D7b replaces the function; no change. Codex found nothing on session revocation, gated grants and their approval, gated role edits, account actions, the default exemptions (role and invitation revocation, invitations, device revocation), refusal records, ordering or teardown | No change | Independently reviewed |

Earlier, documentation-only Codex reviews of the Stage D proposal are in `.project/security/PROMPT06_STAGE_D_E8_E10_CODEX_REVIEW_LOG.md` and the owner review package §9.
| 2026-12-09 | P06-D / D7d | Codex (read-only, `task --fresh --effort high`) | 00009 D7d section and teardown; the containment amendments to `record_refusal`, `account_action_code`, `admin_request_account_action`, `start_account_action`, `execute_account_action`, `admin_approve_account_action`; test 31; the IMP-002a addendum | **No findings.** Codex reviewed dispatch order, filing limits, the eligibility predicate, the refusal path, approval and execution, Option B notification and audit visibility, the clearance tables, guards and tenant keys, the expiry release, and teardown order. *Claude's assessment of Codex's coverage note:* Codex lists the D-3 `delegation_last_admin` branch of approved `contain_disable` as covered by test 31; it is not. The branch is defensive: the requester must be an active user with `users.manage`, and it reached the restricted set through a recovery that required admin-equivalence, so another active admin almost always remains. Recorded as untested in the D7d evidence, not claimed | No change | Independently reviewed |
| 2026-12-09 | P06-D / D7e | Codex (read-only, `task --fresh --effort high`) | 00009 D7e section and teardown; the D7d guard and expiry hooks; the 00008 originals; test 32 | **CX-D7e-1 (Medium):** the repeat notice counts every attempt since the active set began, including expired and invalidated ones. *Assessed:* not a defect. v16 §11.17 notifies "once a user has started more than one attempt since their last clearance… each new attempt after the first"; attempts started are what counts, and expired attempts are what Step A cycling produces. No change. **CX-D7e-2 (Low):** untested branches. *Assessed:* partly valid. Added to test 32: a TOTP factor confirmed after the baseline does not qualify (mutation M15, removing only that half of check 3, now fails), and the guard refuses moving an attempt to another user's session or to a session with another absolute expiry (M16 fails). Trusted-device sign-in never reaches `auth_complete_two_step`, so it is structural and is recorded, not tested; completion with `p_trust_device` is a qualifying path, not a refusal. Codex found nothing on qualification, the lifecycle, the window and rotation, the trigger interaction on password change, lock order, the D7d expiry hooks, privileges, teardown, or audit and notification recipients | Tests added | Independently reviewed |
| 2026-12-09 | P06-D / D7f | Codex (read-only, `task --fresh --effort high`) | 00009 D7f section and teardown; the clearance tables and helpers it uses; test 33 | **CX-D7f-1 (Medium):** `complete_clearance` does not verify that every restriction in the set was cleared, or that the attempt was still pending. *Assessed:* not reachable today, because `bound_clearance_attempt` has just checked under the lock that the attempt is pending and its set equals the active set. The hardening is cheap, so it was made: unless every row was cleared and exactly one attempt completed, it refuses with ACB04 and rolls back. The branch is defensive and untested. **CX-D7f-2 (Low):** stored addresses are not trimmed in the comparisons. *Assessed:* valid. Every comparison now uses `lower(btrim())` on both sides; test 33 adds a user held as ` spaced@… ` (mutation M14 fails without the trim). Codex found nothing on session, user or company scoping, token handling and leakage, path selection, the generic error, the missing lifetime, privileges or teardown; it repeated the untested defensive branches IMP-025 records | Fixed; test added | Independently reviewed |
| 2026-12-09 | P06-D / D8a | Codex (read-only, `task --fresh --effort high`) | 00009 D8a section and teardown; the `start_clearance` change; test 34; the two platform queries | **No findings.** Codex confirmed:
  - Step A and Step B serialize with suspension through the company lock;
  - attempts are closed before sessions are revoked, and expired attempts are recorded as expired;
  - tokens are revoked by the trigger, and restrictions are untouched;
  - actor and details are correct, and the platform row carries no tenant user;
  - reactivation restores nothing, and its recipients are correct, including the `closed_at = suspended_at` selection;
  - validation, conflicts, grants, `search_path`, the interaction with the D7f trigger, and the teardown are correct.
  It repeated the untested defensive branch that IMP-026 records | None needed | Independently reviewed |
| 2026-12-09 | P06-D / D8b | Codex (read-only, `task --fresh --effort high`) | 00009 D8b section and teardown; `app.suspend_company`; test 35; five queries | **CX-D8b-1 (Medium):** the guard checks which transitions are allowed, but not the values a transition writes (`decided_at`, `decided_by_platform_user`). *Assessed:* defence in depth; the owner functions write correct values. Hardened: a transition must stamp the transaction time, and a named platform admin must be active. The CHECK constraints already fix which statuses name an admin. Whether a dismissal is the system outcome (no admin) or a manual one cannot be told apart inside the trigger; the functions decide that. Two tests were added; mutations M22 and M23 each fail without their condition. Codex found nothing on filing, target exclusion, platform data, re-checks, pairing, lock order, `suspend_company`, grants or teardown | Fixed; tests added | Independently reviewed |
| 2026-12-09 | P06-D / D9a and catalogue | Codex (read-only, `task --fresh --effort high`) | D9a registration, teardown and the two writers; tests 14, 16, 29, 31; `check-audit-actions.mjs`; a full comparison of r5 D.2–D.4, D.8 and E.2–E.3 with what 00009 registers and writes | **No findings.** Codex found no undocumented mismatch between r5 and 00009 | None needed | Independently reviewed |
| 2026-12-10 | P06-E | Codex (read-only, `task --fresh --effort high`) | `security.yml`, `.env.example`, SECURITY_CONTROLS, THREAT_MODEL, INCIDENT_RESPONSE, ADR-007 Amendment 1, AUTHENTICATION.md, test 27 suspension section, decision and risk register rows | **CX-P06E-1 (Medium):** the Go module discovery split paths on spaces, so a module could be skipped while the job passed. **CX-P06E-2 (Low):** "filed after the suspension" was simulated by moving `suspended_at`, with no actual attempt to file during the suspension. No other finding: statuses, test references, function names and proposal labels were checked | **CX-P06E-1 fixed:** NUL-separated discovery and loop; the loop was checked in bash with a path containing a space, and a failing module sets the job status. **CX-P06E-2 fixed:** a fresh verified session of the sole admin cannot bind during the suspension, filing is refused (`ACB04`), and only the earlier request exists. The simulation is kept as an isolated test of the fulfilment guard | Independently reviewed; both findings fixed |
| 2026-12-10 | P17 | Codex (read-only, `task --fresh --effort high`) | `apps/api` provider contracts, suites, fakes, `storagelocal`; the six architecture documents; provider matrix; `.env.example` providers block | **CX-P17-1 (Medium):** `JobQueue[Tx any]` does not constrain `Tx`, so an adapter that ignored the transaction could pass the suite and break ADR-009. *Assessed:* mostly not correct. The suite already proves that a job is invisible before commit and never runs after rollback, and an adapter that ignored the transaction fails both, provided its harness begins real transactions. Two real gaps were closed: the `Transactions` doc comment now requires real transactions on the store the adapter writes to (for River, a `pgx.Tx` on the test database), and the suite now tests `ErrTxDone` after commit and after rollback, which was only in the fake's own tests. A mutant that removes the fake's finished-transaction guard fails the new contract test. Codex found nothing else: PKCE, nonce, redirect allowlist, single-use codes, signed URLs, keys, copies, header and Content-Disposition injection, and the documents | Hardened; suite green | Independently reviewed |
| 2026-12-10 | P10/18 | Codex (read-only, `task --fresh --effort high`) | `internal/testdb`, `go-test-template.sh`, `quality.sh`, api-client and web Vitest, Playwright config and specs, turbo and package changes, TEST_STRATEGY, TEST_DATA, QUALITY_DASHBOARD, IMP-031, KL-30/31 | **CX-P1018-1 (Medium):** the guard judged the host's text, so a hosts file resolving `localhost` to a remote server that also reported the expected data directory would be accepted. *Assessed:* valid. Every harness connection (the admin connection and each role pool) now uses `LoopbackOnly`, a pgx `LookupFunc` that refuses any non-loopback answer at connection time, so there is no gap between check and use. Table test, a wiring integration test, and mutants L1–L5 all detected. The shell guard shares the theoretical weakness: KL-32. **CX-P1018-2 (Medium):** the strategy and dashboard state results that the reviewed files did not include. *Assessed:* valid as a process point. The P10/18 evidence now records each run with its environment, and the dashboard's results are taken from it (the PR tier passed, exit 0). Codex found no SQL-injection path in database names and no silent skip | Fixed; tests and mutants added | Independently reviewed |
| 2026-12-10 | P10/18 corrections | Codex re-review (read-only, `--effort medium`) | `LoopbackOnly` and its wiring; evidence, strategy and dashboard wording | Confirmed every connection path sets the resolver, and found no fallback host, TLS or `target_session_attrs` bypass, and the evidence now backs the claims. **CX-P1018-3 (Low):** the wiring test swaps a package variable and would race with parallel tests. *Assessed:* valid but latent; no test in the package calls `t.Parallel`. The test now states that it must never run in parallel | Comment added | Independently reviewed |
| 2026-12-10 | P12 | Codex (read-only, `task --fresh --effort high`) | `ci.yml`; the runner rule in both guards and their tests; the guard self-test; `quality.sh`; the Playwright `E2E_SKIP_BUILD`; CI_CD.md | **CX-P12-1 (Medium):** with no `LOCALAPPDATA`, setting `GITHUB_ACTIONS=true` and an absolute `RUNNER_TEMP` let the caller choose the expected data directory. *Assessed:* valid in principle. It cannot trigger on Windows, where `LOCALAPPDATA` is always set, but a caller-chosen path is what the guard exists to forbid. The rule now accepts only the constant hosted-runner directory, and requires `RUNNER_ENVIRONMENT=github-hosted` and the exact hosted `RUNNER_TEMP`. Regression cases cover a caller-chosen path, a trailing slash, a self-hosted runner, a missing environment and `GITHUB_ACTIONS=1`; the Go test was red first. **CX-P12-2 (Low):** `pnpm-workspace.yaml` was missing from the run-everything paths. *Assessed:* valid; it is added, with `.npmrc` and the shared TypeScript and ESLint configs. Codex confirmed that the gate accepts only `success` and `skipped`, that `BASE_REF` goes through `env`, and the token, credential and secret rules | Fixed; tests added | Independently reviewed |

## CX-P07F-1: Codex read-only review of P07-F units F1–F3 (tenant layer, config, httpx)

A real Codex run (codex-rescue, read-only, high effort). Codex did not run tests or database commands. Three findings; none in the tenant data-access layer or the archtest.

| # | Severity | Finding | Assessment | Action |
| --- | --- | --- | --- | --- |
| 1 | High | `Recover` logged the panic value verbatim; a value can hold SQL text or personal data | Valid | The log now carries only the panic type and the stack. A test panics with an email and an SQL constraint name and checks neither reaches the log. Mutant F1 is detected |
| 2 | Medium | `APIHeaders` omitted `Strict-Transport-Security` and `Permissions-Policy` from SECURITY_CONTROLS §13 | Valid | `Permissions-Policy` is always sent. HSTS comes from `ACUBE_HSTS_MAX_AGE_SECONDS`: production requires it, and none is sent when it is empty (local HTTP). DEFAULT: the max-age value is a deployment decision. Mutants F2, F3 and F5 are detected |
| 3 | Medium | A duplicate `sslmode` could pass the production TLS check | Valid | Duplicate `sslmode` is refused in every environment. Production also checks the configuration pgx actually parses (`pgconn.ParseConfig`): TLS present, certificate and host verification on, every fallback verified. Mutant F4 is detected |

Re-review: these fixes and unit F4 are included in the end-of-phase P07-F review.

## CX-P07F-2: Codex read-only review of P07-F units F4–F9, with the CX-P07F-1 fixes

A real Codex run (codex-rescue, read-only, high effort). Codex did not run tests or database commands. The scope was the session and CSRF code, the server and entry point, the identity signer and its boundary, rate limiting (migration 00010, Go limiter, counter), the validation boundary and contract rule, and the generated server wiring.

**Result: no actionable findings.** Codex checked these explicitly:
- no unsafe-method path bypasses Origin or CSRF;
- forwarding headers are never trusted from an untrusted peer;
- the Go MAC and context match SQL verification;
- no routed body reaches a handler unvalidated, including optional bodies with an unknown length;
- media types other than `application/json` are refused;
- the duplicate scanner handles nesting;
- the counter upsert is atomic with a bounded window;
- a binding failure after validation is a generic 500.

Assessment: accepted. The units' mutation rounds independently cover these properties.

## CX-IMP041-1: Codex read-only review of IMP-041 (approved defaults applied)

A real Codex run (codex-rescue, read-only, high effort). Codex ran no tests.

| # | Severity | Finding | Assessment | Fix |
| --- | --- | --- | --- | --- |
| 1 | High | `ratelimit.New` accepted a nil `Counter`, so an approved rule would panic at request time. If something recovered the panic, the refusal path would be skipped | Valid | `New` refuses a nil counter at start-up; `TestNewRefusesANilCounter` was red first |
| 2 | Medium | `app.rate_limit_peek` was declared `STABLE` but reads `clock_timestamp()` | Valid | Declared `VOLATILE`, with a comment; DB suite and integration tests re-run |
| 3 | Low | The register's pending list still named `assertion_max_seconds` | Valid | Pending list corrected (A6) |

Codex confirmed:
- the eight rules match §3.3;
- the P4 policies stay unenforced;
- the installer holds exactly the ten approved values;
- the records do not overreach the approval.

It also noted that the peek-then-work race can over-admit by at most the number of requests in flight for one key. Assessment: accepted and recorded as KL-35. The approved values set no concurrency ceiling, and the account lockout (BR-SEC-001) remains the primary control.

## CX-IMP041-2: Codex re-review of the CX-IMP041-1 fixes

A real Codex run (read-only). Fixes 2 and 3 were confirmed, and migration 00011 had no remaining issue. Two new findings:

| # | Severity | Finding | Assessment | Fix |
| --- | --- | --- | --- | --- |
| 1 | Medium | A typed nil pointer inside the `Counter` interface passed `New` and could panic at request time | Valid | `New` also refuses a nil pointer inside the interface; `TestNewRefusesATypedNilCounter` was red first |
| 2 | Low | The overview table in `docs/api/README.md` still said "numbers pending Prompt 06" | Valid | Row updated |

## CX-P08F-1: Codex read-only review of P08-F unit W1 (shell, session, menu, tokens, browser tests)

A real Codex run (codex-rescue, read-only, high effort). Codex checked cookie forwarding, SSRF, leaks, caching, redirects, component boundaries, accessibility and tokens, and reported nothing else.

| # | Severity | Finding | Assessment |
| --- | --- | --- | --- |
| 1 | High | The "Approvals" item exposes a reserved module | **Not valid; rejected with evidence.** The contract serves the approvals inbox: `listApprovalInbox`, `getApprovalRequest` and `decideApprovalStep`, under the catalogued code `approvals.decide` (matrix "Approvals inbox (A)"). The reserved entry is "Approval routes, delegation and overdue handling" (APR-003 to APR-005), which the menu does not expose. No change made |

## CX-P09-1: Codex read-only review of P09, first pass

A real Codex run (codex-rescue, read-only). It reported one finding and made a single tool call, so its silence on the other requested areas is **not** treated as clearance. A second, deeper pass was requested (CX-P09-2).

| # | Severity | Finding | Assessment | Fix |
| --- | --- | --- | --- | --- |
| 1 | Medium | `jobs.uniqueStates` (`0b11110001`) would cover cancelled, completed and discarded and leave out pending, retryable and running | **Not valid; rejected with evidence.** `river_job_state_in_bitmask` uses `get_bit`, which counts from the leftmost bit. Evaluated in PostgreSQL, `B'11110001'` is true for exactly available, pending, retryable, running and scheduled. The concern that nothing pins the mapping is valid | DB test 39 now asserts the exact state set for the adapter's mask |

## CX-P09-2: Codex read-only review of P09, second pass (incomplete)

Requested with a line-by-line brief covering 00012, its dependencies, the tests and the attack script. Codex read the migration and tests, then its process was killed before it reported anything, at the same time the session's gate run was stopped for low system memory. **No findings were returned, so this pass is not a review and clears nothing.** It is to be rerun.

## CX-P09-3: Codex read-only review of P09, deep pass (rerun of CX-P09-2)

A real Codex run (codex-rescue, read-only, foreground, completed). It examined all nine SECURITY DEFINER functions in 00012 and the dependency functions, and reported no critical, high or informational findings. It confirmed: search paths are pinned and names qualified; PUBLIC is revoked; `SKIP LOCKED` is used in the claim; token consumption is atomic; `bind_job` checks first; and the Down guard is present. Timing-based enumeration was raised as a hypothesis only, with no supported difference.

| # | Severity | Finding | Assessment | Fix |
| --- | --- | --- | --- | --- |
| 1 | Medium | `issue_job_token` does not re-check that the user and company are active | **Valid, as defence in depth.** `bind_session` checks both when it binds, and `bind_job` re-checks before consuming, so a token for an inactive account could never be used. A suspension committed inside a bound transaction still let a token be issued | Active user and company check added. DB test 40 was red first (suspended company, disabled user after binding), then green |
| 2 | Low | Reset requests that match no eligible account are not audited | **Partly valid.** An unknown identifier recording nothing is the reviewed 00008 design: audit events belong to a company, and an unknown identifier has none. But the 00008 recorder audited any existing account, while 00012 audited only eligible ones | When no eligible account matches but exactly one existing account does (disabled, invited, or suspended company), the request is audited and nothing is issued. Eligible matching is unchanged, so a disabled duplicate never blocks an active account. DB test 42 was red first, then green |

## CX-S2W2-1: Codex read-only review of S2 W2 (password sign-in)

A real Codex run (codex-rescue, read-only, foreground). It reported no critical or low findings. It confirmed the cookie attributes and the keep-signed-in lifetime. Areas it did not comment on (races, assertion misuse, X-Forwarded-For, the session body's company) are covered by tests, not by this review.

| # | Severity | Finding | Assessment | Fix |
| --- | --- | --- | --- | --- |
| 1 | High | The per-identifier limit was not counted when the address limit refused the request | **Valid.** The contract says every request counts | The identifier is counted first, then the address checked, both before any lookup. `TestTheIdentifierLimitCannotBeSidestepped` was red first, then green |
| 2 | Medium | The identifier key (trimmed, lower-cased) did not match the lookup, which upper-cases employee IDs | **Valid** | Fixed (see the re-review); the employee-ID case mutant is killed |
| 3 | Medium | An existing account does an extra failure write, a timing signal | **Valid as a residual.** Per-account lockout and audit are the approved design (00008, Gate 1 F2); an unknown account has no company to audit | Accepted residual KL-47, bounded by the rate limits |

## CX-S2W2-2: Codex re-review of the W2 fixes

| # | Result | Assessment | Fix |
| --- | --- | --- | --- |
| 1 | Fixed | Agreed | none needed |
| 2 | Partially fixed: Go trimmed all Unicode whitespace, while `btrim` trims spaces only, and Go's and PostgreSQL's case tables can differ | **Valid** | Trim spaces only; fold case to one representative per Unicode fold orbit, a superset of what PostgreSQL equates (stricter is the safe direction). `TestIdentifierScopesMatchTheLookup` was red first (the tab case); the `ToLower` mutant is killed by the Greek sigma case |
| 3 | Unchanged; Codex saw no better mitigation within the approved design (a non-tenant audit path would need a new design) | Agreed | KL-47 stays |

## CX-S2W3-1: Codex read-only review of S2 W3 (sessions)

A real Codex run. It reported no critical or high findings. It found these sound: binding before tenant data, the per-session limit scope, the touch cap at the absolute expiry, and audit and revocation in one transaction.

| # | Severity | Finding | Assessment | Fix |
| --- | --- | --- | --- | --- |
| 1 | Medium | CSRF was checked before the binding, so a dead session with a bad CSRF header got 403, not the one 401 | **Valid** | On a CSRF failure, a bind-only check: a dead session gets 401 with the cookie cleared, a live one 403, and nothing is changed. The test was red first, then green |
| 2 | Low | An empty session cookie was not cleared | **Valid** | `session.Present`; the test was red first, then green |
| — | Test gap | The race test ignored the racing reads' responses | **Valid** | Each racing read must be 200 or 401 |

## CX-S2W3-2: Codex re-review of the W3 fixes

Findings 1 and 2: **fixed** (confirmed by inspection). The interleaved timing test was confirmed by inspection: same 2x bounds, and it still fails if the dummy verification is skipped (the mutant was killed locally too). No new defects. Codex gave no explicit verdict on the strengthened race test; it is covered by the local run.

## CX-S2W4-1: Codex read-only review of S2 W4a (two-step)

A real Codex run. It reported no critical or informational findings. It confirmed: fresh keys and nonces in field encryption, an authenticated header and context, constant-time TOTP comparison, the recovery path locking, the trusted-device scoping and cookie, Origin coverage, error mapping, and the 00013 Down migration.

| # | Severity | Finding | Assessment | Fix |
| --- | --- | --- | --- | --- |
| 1 | High | Concurrent requests overrun the 30-failure address limit | **Valid, and worse:** parallel TOTP guesses on one challenge could outrun the 3-attempt lock, because Go verified against a context read before concurrent failures committed | `db.TwoStepAttempt` serialises a user's attempts (advisory lock, then re-read, verify, count or complete, in one transaction). `TestParallelGuessesCannotOutrunTheLock` was red, then green. The address-limit overrun itself is KL-50 |
| 2 | Medium | Inconclusive; no defect confirmed | Agreed: unknown methods and early refusals are counted | none |
| 3 | Low | Truncating division before 1970 | **Valid** | `totp.Step` floor division; the test was red, then green |

## CX-S2W4-2: Codex re-review of the W4a fixes

Finding 1 (parallel guesses against the 3-attempt lock): **fixed**. No lock-order cycle with `lock_company` and `FOR UPDATE`; `hashtext` collisions only add contention. The address limit is partly fixed, as documented (KL-50). Finding 3 (floor division): **fixed**. Recovery path: no equivalent race.

New, Medium: waiting on the per-user lock held an auth-pool connection, so a burst could fill the pool. **Valid.** Fix: `pg_try_advisory_xact_lock`. An attempt that finds the lock held is refused at once and counted against the address, not the user. `TestParallelGuessesCannotOutrunTheLock` was rewritten: red (the attempt waited), then green.

## CX-S2W4-3: Codex re-review of the try-lock fix: NOT PERFORMED

**Codex review unavailable (usage limit until 2026-12-12).** The re-review of the `TwoStepAttempt` try-lock fix was not performed. In its place, the implementer's own assessment, which is not an independent review:
- The 3-attempt lock still holds: an attempt refused as busy never reaches verification.
- A busy refusal gives an attacker no new capability: holding a challenge needs the password, and that already allows locking the authenticator with 3 wrong codes. A refused legitimate user retries, and the refusal never counts against their own lock.

Re-run the Codex review of this change when it is available.

## CX-S2W4b-1: Codex review of S2 W4b: NOT PERFORMED

Codex is unavailable (usage limit until 2026-12-12). Re-run a read-only Codex review of W4b (and of the W4a try-lock fix, CX-S2W4-3) when it is available.

## CX-S2W4b-R1: supplementary Claude subagent review of S2 W4b (not Codex)

A read-only Claude subagent (security reviewer), not an independent Codex review. No High findings and no tenant-isolation hole reported. Assessment of each:

| # | Severity | Finding | Assessment | Action |
| --- | --- | --- | --- | --- |
| 1 | Medium | Re-authentication failures, and wrong confirm codes, feed no lockout counter; only the per-session limit (10 per hour) applies | Valid; the approved design is silent | Recorded as KL-51 (extended to confirm codes); owner decision |
| 2 | Medium | Enrolment needs no re-authentication: a stolen password-only session of an unenrolled user could enrol an attacker's authenticator and revoke the owner's other unverified sessions | Valid as a risk, but this is the frozen design's rule (11.6: start and confirm need only the session; confirming revokes unverified sessions) | Recorded as KL-53; owner decision. Not changed, because the design is frozen |
| 3 | Low | Forget: an expired, never-revoked device answered 204 and was audited although not listed; two calls starting in the same microsecond could both audit | First part valid: fixed test-first (expired device now 404; red, then green). Second part: accepted, negligible | Fixed / recorded in code |
| 4 | Low | Pending and reauth reads run outside the bound transaction | Safe: the database re-verifies under its locks. `fieldcrypt` errors are the opaque `ErrOpen` and carry no key or ciphertext | Comment added |
| 5 | Low | The freshness check is applied in Go and in the database | Both read the same company setting; if they ever disagree, the database refusal becomes a 422. Kept, so the client gets a clear 403 | No change |
| 6 | Low | A user without a password gets the generic 422 for the password method | Acceptable for signed-in users; Google sign-in is not served yet | No change |

Test gaps named: the reused-step case is covered (`reused code` in `TestRemoveTotpRefusals`). Concurrency of confirm, restart and remove rests on the database's company lock, which DB tests 09 and 13 exercise; no API-level race test was added.

## CX-S2W5-1: Codex review of S2 W5: NOT PERFORMED

Codex is unavailable (usage limit until 2026-12-12). Re-run when available.

## CX-S2W5-R1: supplementary Claude subagent review of S2 W5 (not Codex)

A read-only Claude subagent (security reviewer), not an independent Codex review. It reported enumeration, CSRF, tenancy and cookie handling as clean.

| # | Severity | Finding | Assessment | Action |
| --- | --- | --- | --- | --- |
| 1 | Medium-High | Reset confirm ignored the company minimum length, and neither route applied BR-SEC-001's classes or email rule (`password.Check` was unused) | Valid | Fixed test-first: migration 00015, `newPasswordProblem` on both routes; tests red (204 for weak passwords), then green |
| 2 | Low-Medium | Failures-only limits are read-then-count; concurrent requests overrun | Valid, same shape as KL-50 | KL-54 |
| 3 | Low | The per-identifier reset limit lets anyone block a victim's resets | Valid; inherent in the approved rule | KL-55 |
| 4 | Low | Reset-request timing differs for existing accounts | Valid | KL-56 |
| 5 | Low | A NULL from `app_change_password` is counted as a wrong current password | Accepted: the hash is always made by our Argon2id code; a race refusal counting once is harmless | No change |

Test gaps: added keep-signed-in cookie lifetime and trusted-browser revocation on change. Concurrency tests for the limits were not added (KL-54).

## CX-S2W6-1: Codex review of S2 W6: NOT PERFORMED

Codex is unavailable (usage limit until 2026-12-12). Re-run when available.

## CX-S2W6-R1: supplementary Claude subagent review of S2 W6 (not Codex)

A read-only Claude subagent (security reviewer), not an independent Codex review. It reported these areas clean: proxy path mapping and host smuggling, open redirects, reset-token handling, account enumeration, CSRF, outcome mapping against the contract, double submit and labelling.

| # | Severity | Finding | Assessment | Action |
| --- | --- | --- | --- | --- |
| 1 | Medium | The reset page re-read the fragment when React ran its effect twice (StrictMode in development), after stripping it, so valid links showed as dead in development | Valid | Fixed test-first: read-once guard; StrictMode test red, then green |
| 2 | Medium | Focus after a wrong two-step code went to a still-disabled input and was lost | Valid | Fixed test-first: `useFocusAfter` moves focus once the form is enabled; red, then green |
| 3 | Low | Focus was lost after a refused sign-in, a failed reset request or a refused new password | Valid | Same fix: focus returns to the cleared password, the identifier, the new password or the first invalid field; tests red, then green |
| 4 | Low | An expired two-step challenge looks like a wrong code | Valid; a contract limit | KL-60 |
| 5 | Low | A limited reset request said "Something went wrong" | Valid; the limit applies with or without an account, so the wait reveals nothing | Fixed test-first: `limited` outcome and message |
| 6 | Low | `POST /__e2e/shutdown` on the test server had no secret, so any local page could stop it | Valid (nuisance) | Fixed: per-run random secret from the Playwright config, checked in constant time |
| 7 | Low | The proxy 404s other `/api` paths and gives no sign when `ACUBE_API_INTERNAL_URL` is unset | Valid (documentation) | Comment added, and a server log line when unset |

Operations note from the review: `ACUBE_TRUSTED_PROXY_CIDRS` must list the web server, or every user shares the web server's address for per-address limits. Recorded for deployment.

## CX-S2W78-1: Codex review of S2 W7 and W8: NOT PERFORMED

Codex is unavailable: `codex exec` on 2026-12-11 answered with a usage limit until 2026-12-12 13:40. Re-run when available.

## CX-S2W78-R1: supplementary Claude subagent review of S2 W7 and W8 (not Codex)

A read-only Claude subagent (security reviewer), not an independent Codex review. It reported these areas clean: the `?done=` allow-list and the absence of an open redirect, the CSRF pickup after a password change, outcome mapping against the Go handlers, the API's loopback binding, the build tag and the shutdown secret, reset-link handling, the Windows `shell: true` commands and tree kill, the landmark change, and the `mailerKey` refactor.

| # | Severity | Finding | Assessment | Action |
| --- | --- | --- | --- | --- |
| M1 | Medium | The demo web server listened on every interface, so with the public fixture password anyone on the network could sign in | Valid | Fixed: `--hostname 127.0.0.1`; checked live: the LAN address is refused, localhost works |
| M2 | Medium | Every 403 on removal, and every 409 on start and new codes, was read as a specific refusal | Valid | Fixed test-first: mapped by problem code (`recent_two_step_required`, `two_step_already_enabled`, `two_step_not_enabled`); other codes are errors. Red, then green |
| M3 | Medium | Focus fell to the page after a row was removed, and when the new-codes confirmation opened | Valid | Fixed test-first: focus moves to the section heading, and to "Generate new codes". Red, then green |
| M4 | Medium | The success message was inserted with its live region, so screen readers might not announce it; "Copied" was not announced | Valid | Fixed test-first: one polite live region from the first render, and the reload message is set after mount; "Copied" is in a polite live span. Red, then green |
| M5 | Medium | The demo could leave its database behind: Ctrl+C during setup, a mailer holding connections when serving fails, POSIX kills reaching only the wrapper, and a shutdown call with no timeout | Valid | Fixed: the interrupt is caught before the database exists; the mailer stops in a cleanup that runs before the drop; process-group kill off Windows; 3-second timeout. The Windows Ctrl+C path stays unverified (KL-61), and the POSIX path was not run here |
| L1 | Low | The password form was live again between success and reload | Valid | Fixed test-first: it stays busy on success (also for removal) |
| L2 | Low | A password typed for removal lingered after switching to the code method | Valid | Fixed test-first: switching clears both fields |
| L3 | Low | After a limit or server error, focus stays on the now-enabled button's place, not the error | Partly valid: the error is a `role=alert` and is announced | KL-66 |
| L4 | Low | "Sign out Chrome on Windows" repeats, and "Forget trusted browser N" renumbers | Valid | Fixed test-first: names carry the sign-in or trusted date, and so does the announcement |
| L5 | Low | An inline `onSignedOut` would reload the lists if the wrapper ever gained state | Valid | Fixed: a module-level function |
| L6 | Low | A time limit of zero or less ended the demo at once | Valid | Fixed: refused |
| L7 | Low | The launcher dropped a final line without a newline | Valid (theoretical) | Fixed: flushed on end |
| — | Note | The launcher repeats the fixture password from the test code | Accepted: a comment names the source; the demo check signs in with it | No change |

## CX-S2W9-1: Codex review of S2 W9: NOT PERFORMED

Codex is usage-limited until 2026-12-12 13:40. Re-run when available.

## CL-S2W9-1: Claude self-review of S2 W9 (not independent)

| Area | Finding | Disposition |
| --- | --- | --- |
| Enumeration | Only a valid token reveals the invitee's name and email; every refusal is the same 404 body | No change |
| Brute force | Failures count per address; tokens are 256-bit | No change |
| Double audit | The database audits acceptance; the API's `openSession` was changed to skip its audit when given no action | Fixed during implementation |
| Race | Acceptance is single-use under the company lock; tested with 4 concurrent calls | No change |
| Test hook | `/__e2e/invite` exists only in integration-tagged test servers on loopback, behind the per-run secret | No change |
| Privileged enrolment | Not prompted after acceptance | KL-68 |

## CL-S5-1: Claude subagent review of S5 Organisation (not independent)

Run by a read-only Claude reviewer subagent (2026-12-11), not by Codex: Codex is usage-limited until 2026-12-12 13:40, so CX-S5-1 is owed. Verdict: approve, with no critical or high findings.

| # | Sev | Finding | Disposition |
| --- | --- | --- | --- |
| 1 | Medium | Two settings saves with the same ETag could both pass the version check (row read without a lock) | Fixed: the save locks the row (`FOR NO KEY UPDATE`). Reproduced first by `TestConcurrentSettingsSaves` (two 200s in round 2) |
| 2 | Medium | A department whose parent was later deactivated could not be edited: the screen hid the parent and the API refused the unchanged parent | Fixed: the API checks the parent only when it changes (`TestEditUnderAnInactiveParent`); the screen lists the current parent marked "(inactive)" (`structure.test.tsx`) |
| 3 | Medium | The settings screen checked only minimums; the database holds the approved BR-SEC-001 limits (D6), so in-range-looking values were refused | Fixed: the screen applies the same limits (approved in BR-SEC-001, not new rules), tested |
| 4 | Medium | A calendar manager without `organization.structure.view` lost branch calendars with no explanation | Fixed: a notice says branch calendars need access to branches (`holidays.test.tsx`) |
| 5 | Low | `/me/holidays` could follow a future-dated position | Fixed: position must have started (`effective_from <= current_date`) |
| 6 | Low | Published calendars were read-only in the API only | Fixed: restrictive draft-only policies on `holidays` in 00017; `db/tests/47` adds, renames and removes on a published calendar |
| 7 | Low | Settings without an ETag stayed on "Loading" | Fixed: error state, tested |
| 8 | Low | `loadCalendars` loads holidays of all calendars when filtering by year | Accepted: correct, small data; revisit with reports |
| 9 | Low | Unmapped 22023/23514 give a form-level message | Accepted: the dialog shows the general message |
| 10 | Test gap | `TestOrganizationSettings` accepts 400 or 422; no cross-company test for holidays and publish | Accepted for now: RLS returns 404 there (reviewer checked the path); tests to add with CX-S5-1 |

## CL-S3-1: Claude subagent review of S3 Users & roles (not independent)

Run by a read-only Claude reviewer subagent (2026-12-11), not by Codex: Codex is usage-limited until 2026-12-12 13:40, so CX-S3-1 is owed. No high findings. It confirmed tenant isolation in the three 00018 functions, the refusal commit before 403, keyset paging and LIKE escaping, and branch-scoped listing in SQL.

| # | Sev | Finding | Disposition |
| --- | --- | --- | --- |
| 1 | Medium | Every 409 showed one fixed sentence ("already holds this role", "already disabled"), even for `invalidated` or another reason | Fixed: messages by code (`no_change`, `invalidated`, other), tested |
| 2 | Medium | A disabled person's grants showed "Active" and their effective permissions read as in force | Fixed: grants show "Not in effect" and the panel says none apply until sign-in is enabled, tested |
| 3 | Medium | An account changed on the page overrode every later list load (stale after a new search or another admin's change) | Fixed: each list load clears local changes; test fails without the fix (mutation checked) |
| 4 | Low | The API refused revoking the Employee role (`409 employee_role`) before the database decided, unrecorded | Fixed by removal: no approved document states this rule, so it was an invented rule. The database decides every revoke. Contract text, ERRORS.md, IMP-060, screen and tests updated; own-grant revoke now asserts the recorded `delegation_self` refusal |
| 5 | Low | `users_with_two_step` checked `users.view` but not the caller's branch scope | Fixed in 00018: only users the caller's scope covers. `db/tests/48` shows a branch viewer learns nothing outside their branches (red first) |
| 6 | Low | A "Show more" answer arriving after a new search appended the old query's rows | Fixed: load generation guard; test fails without it (mutation checked) |
| 7 | Low | A success banner could stay beside a new error | Fixed: each action and dialog clears both |
| 8 | Low | Branch error not tied to the checkboxes; form, table and section shared the name "People" | Fixed: a labelled group; names "Find people", "People list" |
| 9 | Low | `current_user_covers_user` runs per candidate row on the users list | Accepted: fine at current sizes; revisit with a set-based scope join if large companies appear |

## CL-S6A-1: Claude subagent review of S6a employee records (not independent)

Run by a read-only Claude reviewer subagent (2026-12-11), not by Codex. Codex is usage-limited until 2026-12-12 13:40, so CX-S6A-1 is still owed.

There were no high findings. The reviewer confirmed:
- the scope check runs before every record and position read;
- the database re-checks write scope (current, effective and new branch);
- the keyset cursor is tied to its sort and has an id tiebreak;
- PATCH distinguishes null from absent;
- 00019 is a pinned-search-path definer with EXECUTE granted to `acube_app` only.

| # | Sev | Finding | Disposition |
| --- | --- | --- | --- |
| 1 | Medium | After an edit, a position change reloaded the record but the screen kept the edited copy: old position in the header, old version for the next edit | Fixed: a position change drops the edited copy before reloading. The test failed first |
| 2 | Medium | The manager picker lists the first 100 people only | Accepted as KL-81: a searchable person picker is shared work with approvals and projects |
| 3 | Medium | While a new filter loaded, the old rows and their next-page cursor stayed. "Show more" could send the old cursor with the new query (422 when the sort changed) | Fixed: rows and Show more are shown only for the query that produced them. The test failed first |
| 4 | Low | Current, Scheduled and Past use the browser's date, while the server uses the company's time zone, so they can differ around midnight | Accepted: the label is informational, and the server decides every date rule. Revisit if the contract adds a position state |
| 5 | Low | An edit that changed nothing still made a new version and an `employee.updated` audit event, invalidating other editors' versions | Fixed: nothing different answers the record as it is, with no write. The test failed first; an empty body is refused by the contract (422) |
| 6 | Low | Moving someone to, or creating them in, a branch outside the caller's scope answers 404 (the database's ACB04) | Accepted: the database is the authority. The screen says "only branches in your scope". Same as KL-77 for grants |
| 7 | Low | Cursor keys rely on one collation and on fixed-width employee codes | Accepted: the cursor is opaque and tied to the sort, and the code width is the company's configured format (HR-003) |
| 8 | Low | Choosing a status also applies unsubmitted search, branch and sort edits | Accepted: a status button submits the whole filter form, as designed |

## CL-S6B-1: Claude subagent security review of S6b-1 bank accounts and invitations (not independent)

Run by a read-only Claude security reviewer subagent (2026-12-11), not by Codex. CX-S6B-1 is still owed.

There were no critical or high findings, and no path leaks a full account number. The reviewer confirmed:
- the ciphertext context binds the company and the row, and nothing decrypts it;
- the policy functions cannot raise for unbound callers;
- the column grant does not block the `updated_at` trigger;
- issue and link share one transaction under the company lock;
- the dialog drops the number when it closes.

| # | Sev | Finding | Disposition |
| --- | --- | --- | --- |
| 1 | Medium | Two concurrent primary adds: the second hit the one-primary index and answered a misleading 409 "duplicate" | Fixed: a transaction-scoped advisory lock per employee serialises adds. A concurrent-add test passes three times in a row. Honest note: it also passed with the lock removed (the race window is too narrow to reproduce), so it is a smoke check, not proof |
| 2 | Medium | The contract allows 4-digit numbers, so "last 4" can be the whole number | Accepted as KL-85: a minimum length is a bank or business rule for the owner. The contract and table both allow 4 to 34 digits |
| 3 | Medium | Two concurrent first invitations: the second failed with the misleading `invitation_refused` | Fixed: the same per-employee lock, so the second becomes a re-issue |
| 4 | Low | `AuditedRead` lets a cross-site top-level GET commit a view event and extend the idle time; no data leaves | Accepted: no change is possible, and the method gate is tested. Session cookies are SameSite (S2). Fetch-metadata checks belong to a platform-wide decision |
| 5 | Low | A failed link answered 404 for a visible employee | Fixed: mapped to `invitation_refused` |
| 6 | Low | The demoted primary has no event of its own | Accepted: audit names and fields are an approved list. `employee.bank_account_added` records the change |
| 7 | Low | The server did not cap the holder's name | Fixed: 1 to 200 characters, as the table checks. The number and IFSC are held to the contract's patterns by the request validator |

## CL-S6C-1: Claude subagent review of S6c My profile (not independent)

Run by a read-only Claude reviewer subagent (2026-12-11), not by Codex. CX-S6C-1 is still owed.

The verdict was approve, with no critical or high findings. The reviewer found no cross-person leak:
- the own-record case is inside the single restrictive policy;
- `employees` is unique on (tenant, user);
- an unbound caller matches nothing;
- writes are unchanged.

| # | Sev | Finding | Disposition |
| --- | --- | --- | --- |
| 1 | Medium | Own bank reads are not audited, although HR reads are | Accepted: the contract sets `x-acube-audit: none` for `listMyBankAccounts`, and the answer is masked. Audit names and their use are approved, not chosen here |
| 2 | Low | A person with no linked record sees "No bank account on record" on Bank & IDs | Accepted: Overview explains the missing link. Wording only |
| 3 | Low | The tab links had no visible focus ring and could clip it | Fixed: focus-visible ring and room for it |
| 4 | Low | "Bank & IDs" promises identifiers that are not shown | Fixed: the tab says statutory IDs are not shown yet (the label is the design's, 01-11-c1) |

## CL-S11-1: Claude subagent review of S11 clients and projects (not independent)

Run by a read-only Claude reviewer subagent (2026-12-11), not by Codex. CX-S11-1 is owed.

The verdict was approve, with no critical or high findings. The reviewer checked that:
- scope and tenant isolation hold (the restrictive policies are AND-ed with the tenant policy);
- no response carries rates, and rate reads and writes need all-scope billing access in both the API and the database;
- concurrent rate setting serialises on the assignment lock;
- keyset pagination is consistent;
- only the seven approved audit names are used.

| # | Sev | Finding | Disposition |
| --- | --- | --- | --- |
| 1 | Medium | A cursor that decodes but carries a bad id (or a bad date for a date sort) reached SQL and answered 500 | Fixed: the cursor id must be a UUID and a date-sort key an ISO date (422 `/cursor`). Red first: `TestClientsAndProjects` got 500 |
| 2 | Low | Turning an assignment or project non-billable leaves its rates in place; the rate history still shows them | Accepted as an open business question (KL-89); no rule invented. Rates in force are listed only for billable work, so nothing non-billable earns |
| 3 | Low | Assignments are accepted on closed projects, before the project starts, and for people who have left | Accepted as an open business question (KL-89) |
| 4 | Low | `listMyAssignments` has no permission check | No change: the contract's permission is `own` (any signed-in user), and the query reads only the caller's linked record |

During the real-API journey, a defect in the rates section was found and fixed: it did not reload after an assignment was added. A red-first unit test now covers it (projects.test.tsx, "reloads the rates after an assignment changes").

## CL-S4-1: Claude subagent review of S4 audit log and notifications (not independent)

Run by a read-only Claude reviewer subagent (2026-12-11), not by Codex. CX-S4-1 is owed.

The verdict was approve, with no critical or high findings. The reviewer confirmed:
- every writer of notifications and audit rows other than the application's `RecordAudit` is a definer function, so the REVOKE breaks none;
- the policies are restrictive over the tenant policy;
- the keyset cursor keeps microseconds;
- mark-read serialises and keeps the first read time;
- the RESET ROLE read-backs in database tests 09, 12 and 14 do not weaken what they test;
- no notification type or rule is invented.

| # | Sev | Finding | Disposition |
| --- | --- | --- | --- |
| 1 | Medium | The bell counted once, so it stayed stale after marking read | Fixed: the inbox announces a change and the bell counts again. Red first in `activity.test.tsx` ("counts again when a notification is marked read") |
| 2 | Medium | The contract names `notification.preferences_updated` for the PUT, but nothing is audited | Accepted and recorded (IMP-065 §3, KL-90): no preference can change, so nothing is stored to audit. The event will be written when preferences become storable. The contract is unchanged |
| 3 | Low | The contract does not say `to` is exclusive | Recorded here: the server treats `to` as exclusive, and the web sends the next business day's midnight. A contract wording addendum is owed with the next audit change |
| 4 | Low | `zonedMidnight` can be an hour off at a daylight-saving midnight | Accepted: company time zones in use (Asia/Kolkata) have no daylight saving |
| 5 | Low | The bell's count is not announced live | Accepted: the bell's name carries the count, and announcing every change would be noisy |

Noted for the email worker: the unused sqlc queries `CreateNotification`, `MarkRead` and `CreateDelivery` would fail under the application role. Sending must go through definer functions or the worker role.



## CL-S10-1: Claude subagent review of S10 leave and S7 approvals (not independent)

Run by a read-only Claude reviewer subagent (2026-12-11), not by Codex. CX-S10-1 is owed.

The verdict was warning: no tenant isolation or authorization holes. The reviewer confirmed that self-approval and self-adjustment are refused by the API and the database, the status trigger, the half-day count, the holiday lookup by the employee's branch on each date, the fallback approver, and the balance checks serialised by the advisory lock.

| # | Sev | Finding | Disposition |
| --- | --- | --- | --- |
| 1 | Important | After narrowing the dates to one day, the Day selector showed "Morning only" while an afternoon request was sent | Fixed: the shown, counted and sent pair is one value. Red first in `leave.test.tsx` ("#1 shows the half it sends") |
| 2 | Important | Lists showed one page: the approvals inbox (50), HR's requests (25) and My requests (25, with counts from that page) | Fixed: My requests and the inbox follow every page (up to 20); HR's list has Show more. Red first in `leave.test.tsx` (two "#2" tests) |
| 3 | Nit | A morning and an afternoon request on the same day were refused as overlapping | Fixed: overlap is compared in half-day slots. Red first in `TestHalfDaysOnOneDay` |
| 4 | Nit | A cancel and a decision could deadlock (different lock order) | Fixed: deciding locks the leave request first, as cancelling does (`leave.Lock`). Not reproduced in a test |
| 5 | Nit | Lowering a type's days a year could take balances below zero | Fixed: refused with 409 `balance_below_zero`. Red first in `TestLowerAllowance` |
| 6 | Nit | `leave.manage` alone could not read the balances, adjustments or requests it manages | Fixed: reads accept either code, as the policies do. Red first in `TestManageOnly` |


## CL-S9-1: Claude subagent review of S9 attendance (not independent)

Run by a read-only Claude reviewer subagent (2026-12-11), not by Codex. Codex is usage-limited until 2026-12-12 13:40, so CX-S9-1 is owed. The reviewer read the migration, the attendance package, the shared leave helpers, the approvals dispatch and the month view. It did not read `db/tests/55`, the contract, the e2e specs or four of the web files.

The verdict: no Critical or High findings.

The reviewer checked these areas and found nothing:
- Punch isolation: column grants, the insert policy, and the invoker trigger reading only the employee's own punches.
- Corrections isolation, including self-approval refused by the policies and by `decideApprovalStep`.
- The employee-month authorization (404 without coverage).
- Lock order between cancelling and deciding.
- The pending-per-day guarantee.
- Worked-minute pairing and time zones.
- The window, step and cursor checks.

| # | Sev | Finding | Disposition |
| --- | --- | --- | --- |
| 1 | Medium | A reader with an attendance code but no leave code saw approved leave days as "no record", because the leave policies hid them | Fixed: the month reads leave through `app.attendance_leave_days`. This definer function returns approved leave only to the employee, their manager or an attendance-code holder covering them. Red first in `TestMonth` (HR holds `attendance.view` only). Test 10 pins the definer (verified 256 → 257) |
| 2 | Medium | An approved correction replaces the day's times, so a punch made later that day shows in the list but not in the hours | Accepted as a provisional rule, recorded in IMP-067 item 4 ("an approved correction is the day's record") |
| 3 | Low | A past day with a check-in and no check-out read "Checked in" | Fixed: it reads "No check-out" on a past day. Red first in `attendance.test.tsx` ("dayWords") |
| 4 | Low | The approver could still change a decided correction's comment | Fixed: `guard_correction_status` also freezes `decision_comment` once decided. Red first in `db/tests/55`. Leave has the same gap; recorded in KL-93 for the leave module |
| 5 | Low | A correction could be asked for a day before joining, or for a holiday, weekly off or leave day | Days before joining are refused (422), red first in `TestCorrections`. The other days are allowed and recorded in IMP-067 item 4 (a person may work on a holiday) |
| 6 | Low | `Settle` ignored rows affected | Fixed in attendance and leave: settling anything but one pending row is an error, and the decision rolls back. This is defensive and not reproduced in a test |
| 7 | Nit | A voice user saying "click 3" may find the day number ambiguous inside a longer name | Accepted: the name starts with the full date, which contains the number |

Also found while running the full suite: `TestInviteEmployee` failed once under load with a 422. The handler set an invitation's expiry from the application's clock. The database caps the expiry at the transaction's `now()` plus the maximum, so a delay of more than a second overshot the cap. The expiry is now taken from the transaction's clock (`employees/sensitive.go`). This was a pre-existing S6b defect. After the fix, the package and the full suite passed.

## CL-S12-1: Claude subagent review of S12 timesheets (not independent)

A read-only Claude reviewer subagent ran this review on 2026-12-12, not Codex. Codex is usage-limited until 2026-12-12 13:40, so CX-S12-1 is still owed.

The reviewer read:
- the migration and the whole timesheets package;
- the approvals dispatch, the demo seed and the contract;
- the web client, the timesheet page, the approvals tab and HR's weeks.

It ran no tests. Verdict: no High findings.

It checked these areas and found nothing wrong:
- entry and week IDOR (`ownEntry`, and the select policies);
- write isolation (policies, column grants, the entry trigger);
- add, copy and submit racing each other (the per-employee advisory lock), and the approver's row lock;
- settling only a submitted week, with exactly one row affected;
- moving an entry onto a full day;
- the edge cases of copying;
- cursor pagination;
- field-error mapping;
- week arithmetic on the web.

| # | Sev | Finding | Disposition |
| --- | --- | --- | --- |
| 1 | Medium-low | Adding an entry to a submitted or approved week checked the entry first, so a bad entry gave 422 instead of 409 `week_locked` | Fixed: the add handler now checks that the week can still be edited first. Test in `TestSubmitAndDecide`, written after the fix, then mutation-verified red with the check disabled |
| 2 | Medium-low | A submitted week cannot be withdrawn, so it stays locked if the approver never acts | Accepted as a provisional default and recorded in KL-94. The leave fallback approver (HR) can still decide it |
| 3 | Low | Through direct SQL, an employee could mark a week submitted against any request they can see | Fixed: `guard_timesheet_week` submits a week only with its own pending `timesheet.week` request. Test in `db/tests/56`, mutation-verified red |
| 4 | Low | The entry trigger accepted closed projects; only the API refused them | Fixed: the trigger requires that the project is not closed. Test in `db/tests/56`, mutation-verified red |
| 5 | Low | "Last saved" does not move forward when an entry is deleted | Accepted (KL-94). Changing it would need the application role to update a week's `updated_at`, which the grants deliberately withhold |
| 6 | Low | The projects list merges two separate assignments to the same project, so the dialog offers the gap days | Accepted (KL-94). The server refuses those days with `not_assigned` |
| 7 | Low | The contract's `jiraRef` pattern does not allow surrounding spaces, although the server trims them | Accepted. The web trims before sending |

## CL-S13-1: Claude subagent review of S13 assets (not independent)

A read-only Claude reviewer subagent ran this review on 2026-12-12, not Codex. Codex is usage-limited until 2026-12-12 13:40, so CX-S13-1 is still owed.

The reviewer read the migration, the assets package and its tests, and the contract. It did not read `db/tests/57`, the web files or the seed, and ran no tests. Verdict: approve; no Critical, High or Medium findings.

It checked these areas and found nothing wrong:
- tenant isolation (the tenant policy on all three tables, composite foreign keys, restrictive policies only);
- all-branch scope (a branch-only grant fails both the API and row security);
- the custody guard's skip when no user is bound: a session of the application role that is not bound sees no rows at all, so only the owner or maintenance role, which bypasses row security anyway, can reach it;
- hand-over races (the asset row lock and the one-open-custody index), self hand-over;
- acknowledgement (holder only, once, stamped by the database, never after a return);
- request stages (forward only, final states, cancel only while new, never one's own);
- search escaping and cursor validation.

| # | Sev | Finding | Disposition |
| --- | --- | --- | --- |
| 1 | Low | Moving a request to a later stage without a note erased the note IT gave earlier | Fixed: a stage moved without a note keeps the last note. Test in `TestRequests`, red before the fix |
| 2 | Low | Only the API checked that a repair, replacement or return names a device the requester holds; direct SQL by the application role could name anyone's device | Fixed: the insert policy requires the requester's open custody of the device. Test in `db/tests/57`, red before the fix |
| 3 | Note | An IT administrator may record the return of a device they hold themselves, though handing one to oneself is refused | Accepted (KL-95); a product question for BR-AST-001 |
| 4 | Note | Whether the employee is current and joined by the hand-over date is checked by the API, not the database | Accepted (KL-95); the API and the owner-role seed are the only writers |
| 5 | Note | A device's status is not tied to custody in the database | Accepted: the contract leaves `assigned` out of edits, editing a held device's status is refused (409), and hand-over and return run under the asset lock |

## CL-S14-1: Claude subagent review of S14 reports (not independent)

A read-only Claude reviewer subagent ran this review on 2026-12-12, not Codex. Codex is usage-limited until 2026-12-12 13:40, so CX-S14-1 is still owed.

The reviewer read:
- the migration;
- the reports package and its tests;
- the contract;
- the seed diff;
- the web feature, page and real-API journey.

It ran no tests. It found no Critical or High issues, and nothing wrong in these areas:
- tenant isolation (only the tenant policy on employees, positions, branches and departments, so the joins cannot drop rows silently);
- filters that only narrow the covered set;
- the module codes checked before any aggregate;
- CSV formula escaping;
- integer rounding in `Attrition`;
- the 366-day boundary matching the web;
- the web's report list matching the API's checks.

| # | Sev | Finding | Disposition |
| --- | --- | --- | --- |
| 1 | Medium | Coverage used each person's branch today, but rows were grouped and filtered by their branch on the report's day. A Coimbatore-only reader could see someone who has since moved to Coimbatore counted under head office, and a head-office filter returned a count for a branch the reader does not cover | Fixed: a person counts only when the reader covers them today **and** their branch on the report's day. The new definer function `app.bound_user_covers_branch(code, branch)` reveals only the caller's own grants. Test in `TestHeadcount` (Ravi's move on 2 Dec), red before the fix. Test 10 fingerprint 261 → 262 |
| 2 | Medium | Edge reconciliation: someone leaving on the period's first or last day counts both in the headcount and as a leaver, so opening + joiners − leavers need not equal closing. Attrition is "—" when opening and closing are both 0 even with a leaver | Kept as the stated provisional rule; the movement card now says so in words. Recorded in KL-96 for the owner's exit-day decision |
| 3 | Low | A malformed period was refused (422) before the permission check (403) | Fixed: permission first in all four period reports. Test in `TestMovement`, red before the fix |
| 4 | Low | The month series relied on the session time zone (`date_trunc` on a date gives a timestamp with time zone) | Fixed: date arithmetic made explicit (`::date` series, month end as next month's first day − 1). Tests pass |
| 5 | Low | If a reports reader cannot list branches or departments, the filter lists show only "All" with no message | Accepted (KL-96): HR holds the organisation read code in the default roles |
| 6 | Note | The headcount date has no upper bound in the API (the web limits it to today) | Accepted: a future date counts people joined by then, which is harmless |

## CL-DASH-1: Claude subagent review of the dashboard (not independent)

A read-only Claude React reviewer subagent ran this review on 2026-12-12, not Codex. CX-DASH-1 is still owed. The reviewer read the dashboard feature, the page, the layout spec and the mock change, and ran nothing. It found no violations of the hook rules, no retry loops and no key problems, and nothing that breaks on narrow screens.

| # | Sev | Finding | Disposition |
| --- | --- | --- | --- |
| 1 | High | The holiday's day and month existed only in the decorative (aria-hidden) date tile | Fixed: each holiday shows "Friday, 25 Dec" as text. Test red before the fix |
| 2 | High | The leave card hid itself when only its own copy of a duplicated load failed. Balances, timesheet weeks and holidays were each fetched twice | Fixed: each shared list loads once in the employee dashboard and is passed to both cards. The tile shows the failure and the retry. Tests count the calls (red before) and check for one message |
| 3 | Medium | A notification's date used the UTC day | Fixed: the company's day (20:00 UTC on the 11th shows as 12 Dec in Kolkata). Test red before the fix |
| 4 | Medium | A notification's `linkPath` became a link without checks; a `//host` path would leave the site | Fixed: `safePath` accepts only `/` followed by neither `/` nor `\`; otherwise the title is plain text. Tests red before the fix. The notifications page checked only `startsWith("/")`, so `//host` and `/\host` became links. On 2026-12-12 it was changed to use `safePath` too, with a test that was red before the fix |
| 5 | Medium | A double click could send two punches; the button re-enabled before the reload; a signed-out answer only showed an error | Fixed: an in-flight ref guard; the button stays disabled until the day is re-read and the fresh answer is shown; a signed-out answer goes to sign-in. The same-tick double-click test passes **with and without** the ref, because React applies a click's state before the next event, so the button is already disabled. The ref is kept as defence in depth, and the test is not claimed to prove it (mutation-checked) |
| 6 | Medium | The greeting card called `/me/profile` for accounts without an employee record | Fixed: not called. Test red before the fix |
| 7 | Low | When next year's holidays failed to load, the card could say "no more holidays" | Fixed: that failure is shown when this year has nothing left; otherwise the card notes that next year's list could not be loaded |
| 8 | Low | Requests were sorted by comparing timestamp strings | Fixed: they are compared as instants. Test red before the fix |
| 9 | Low | The date and greeting are fixed when the page renders | Accepted: the dashboard is re-rendered on every visit |

## CL-OV-1: Claude subagent review of the people overview (not independent)

A read-only Claude React reviewer subagent ran this review on 2026-12-12, not Codex. CX-OV-1 is owed. The reviewer read the overview, its logic, `use-load`, the page, the screen and the menu change, and ran nothing. It found no blockers. It confirmed the period helpers, the access checks and that cards the viewer may not read are not requested.

| # | Sev | Finding | Disposition |
| --- | --- | --- | --- |
| 1 | Medium | After a branch change, `useLoad` kept the previous figures until the new ones arrived, while the labels already named the new branch. Cards could also mix branches | Fixed: the cards are remounted for each branch (`key`), so every card shows its loading state until its own branch's figures arrive. Test red before the fix: it holds Coimbatore's responses and checks that the all-branches figures are gone |
| 2 | Medium | The inbox card counted only the first 50 items without saying so | Fixed: when there is a next page, the card says the counts come from the first 50 items. Test red before the fix |
| 3 | Medium | The attendance rate counts people on leave or off, and could read as absenteeism; branch rows showed "0%" without people | Partly fixed: rows without people show no percent. The rate and its note stay, recorded in KL-98 as an owner decision on the rate's base |
| 4 | Medium | When the attendance report failed, the branch table showed 0 check-ins for every branch | Fixed: the column shows "—" when attendance did not load. Test red before the fix |
| 5 | Low | The four KPI retry buttons had the same name, and the Key figures region had no heading | Fixed: each retry names its figure; the region has a visually hidden heading. Tests red before the fix |
| 6 | Low | A branch-list failure leaves only "All branches", with no message | Fixed later on 2026-12-12: the page says the branch list could not be loaded and that the figures are for all branches; the load ignores a late answer after the page is left. Test red before the fix |
| 7 | Low | `can` was missing from the deps of two loads | Fixed: added. `can` comes from the server and does not change today |
| 8 | Note | The menu item shows for `reports.view` alone; a viewer without the directory reaches "No access" | Fixed later on 2026-12-12: menu items can carry an all-of rule, and the overview item needs `employees.directory.view` too. Test red before the fix |

## CL-TL-1: Claude subagent review of team leave (not independent)

A read-only Claude React reviewer subagent ran this review on 2026-12-12, not Codex. CX-TL-1 is owed. The reviewer read the logic, the lists, the page, the screen, the menu entry and the leave client. Its shell failed, so it did not read the tests or the mock. It found no blockers. It confirmed the 60-day window, the API's overlap filter, the half-day labels, the region names and the states.

| # | Sev | Finding | Disposition |
| --- | --- | --- | --- |
| 1 | Medium | `allPages` stops after 20 pages, and the list then looked complete | Fixed: the page says how many requests it shows and that the list is incomplete. Test red before the fix (a mock that never ends) |
| 2 | Medium | A pending request already under way sits under "Coming up" | Kept: it is not a confirmed absence. The note now says "including requests already under way". A logic test pins the placement, and a list test (red before) checks the note. Recorded in KL-99 |
| 3 | Low | Long names were truncated with no way to read them | Fixed: names wrap |
| 4 | Low | `today` is fixed when the page renders | Accepted: as on every page; recorded in KL-99 |
| 5 | Low | Requests with the same dates had no name order | Fixed: ties are ordered by name. Test red before the fix |
| 6 | Low | The local variable `window` shadowed the global | Fixed: renamed `range` |

## CL-OV-2: Claude subagent review of the "On leave today" card (not independent)

A read-only Claude React reviewer subagent ran this review on 2026-12-12, not Codex. It is covered by the owed CX-OV-1. The reviewer read the card and its load, and ran nothing. It found no blockers, and confirmed the parent-level load, the dependencies and the second filter on the client.

| # | Sev | Finding | Disposition |
| --- | --- | --- | --- |
| 1 | Medium | The count was of requests, so one person with two requests today counted as two people | Fixed: the count is of distinct people; each request still has its own row. Test red before the fix |
| 2 | Medium | A half day read as a full absence in the headline | Fixed in words: "on leave, for all or part of the day". Each row already shows the half. Recorded in KL-98 |
| 3 | Low | "(list incomplete)" did not say the count is a lower bound | Fixed: "N or more people" |
| 4 | Low | The long note could wrap unevenly in the three-card row | Fixed: the note is shorter |

## CL-SO-1: Claude subagent review of the signed-out frame (not independent)

Codex was tried first on 2026-12-12 and refused with a usage limit ("try again at 1:40 PM"), so the independent review CX-SO-1 is owed. A read-only Claude React reviewer subagent ran this review instead. It read the files but ran nothing.

| # | Sev | Finding | Disposition |
| --- | --- | --- | --- |
| 1 | High | The unlayered submit-button styles replaced the button's focus ring, so keyboard focus was invisible | Fixed: a `:focus-visible` ring on `[data-submit]`. Its test in `signed-out-css.test.ts` was red before the fix |
| 2 | Medium | The photo panel's h2 came before the form's h1 in reading order | Fixed: the stack comes first in the DOM, and CSS `order` shows the photo first. A frame test pins the order |
| 3 | Medium | "ISO 27001:2022 certified" and "About 2 min" are claims | "About 2 min" replaced by "3 steps". The ISO chip is kept: it is in the owner's logo and design. The certification is a fact only the owner can confirm, recorded in KL-100 |
| 4 | Medium | The activation help said the email may go to a personal address | Fixed: "to your email address". "Works once" is kept: acceptance consumes the invitation, and the approved invitation page already says it |
| 5 | Medium | The animated eye was chosen by the `icon` prop | Fixed: an explicit `animatedEye` prop |
| 6 | Low | The show/hide button both changes its label and sets `aria-pressed` | Not changed: the existing interaction spec §18 behaviour, used across the app; noted for the accessibility pass |
| 7 | Low | `aria-describedby` on the sign-in form, which has no role | Not changed: it was there before this unit; noted |
| 8 | Low | Nothing guarded the `.ac-so` scoping of the unlayered CSS | Fixed: `signed-out-css.test.ts` fails on any rule not under `.ac-so` |
| 9 | Low | The keyframe names are global | Not changed: no collision today; the scoping test covers rules only |
| 10 | Low | Anything inside a `data-bleed` container is skipped by the layout check | Accepted: both containers hold SVG art only, and the comment in `layout.ts` says so |
| 11 | Low | Contrast of the eyebrow over the photo cannot be measured by axe | Open: the values are the design's, over its dark gradient. A manual check is owed (KL-100) |

## CL-SH-1: in-app top bar and sidebar (IMP-075), 2026-12-12

Reviewer: a Claude subagent (`ecc:react-reviewer`), read-only. This is a Claude self-review, not an independent Codex review: Codex had reached its usage limit until 13:40. **CX-SH-1 (Codex) is owed**, with CX-SO-1. One review cycle.

| # | Sev | Finding | Disposition |
| --- | --- | --- | --- |
| 1 | High | The quick action did nothing when its page was already open: the dialog's state read `?apply=1` / `?new=1` only on first mount | Fixed: on the same page the top bar sends an `acube:quick-action` event and the screen opens its dialog; the parameter still opens it from another page. Tests for the header and both screens, the header's red first |
| 2 | Medium | Ctrl K (and Ctrl /) opened over a dialog already open, such as a half-filled form | Fixed: ignored while a dialog is open, when another handler took the key, or on key repeat. Test red first |
| 3 | Medium | "Nobody by that name" showed while people were still loading | Fixed: "Searching…" until the answer for the exact query is in |
| 4 | Medium | The highlighted row could change when people arrived | Fixed: groups follow the export's order (Pages, Actions, People), so people arrive below what is highlighted |
| 5 | Medium | A thrown error in the people search went unhandled | Fixed: caught; the palette lists nobody and pages and actions still work |
| 6 | Low | Enter during IME composition chose a row | Fixed: ignored while composing |
| 7 | Low | Group headings were presentation, not groups | Fixed: `role="group"` with `aria-labelledby` inside the listbox |
| 8 | Low | The scroll-into-view effect ran on every render | Fixed: runs when the highlight or the rows change |
| 9 | Low | People's names stayed in state after the palette closed | Fixed: cleared on close |
| 10 | Low | `replaceState` dropped other parameters and the hash | Fixed: `dropParam` removes only the one parameter and keeps the history state |
| 11 | Low | An unreachable branch in `crumbsFor` | Fixed: removed |

## CX-SO-1, CX-SH-1, CX-DASH-1: Codex read-only review of 14a8b8c, c90583b and bd1a21a (2026-12-12)

`codex exec --sandbox read-only` over the signed-out screens, the in-app top bar and the dashboard, after its usage limit reset. Two findings; no high-severity issues, and none in the signed-out screens or the top bar.

| # | Severity | Finding | Assessment | Outcome |
| --- | --- | --- | --- | --- |
| CX-DASH-1 #1 | Medium | `dashboard.tsx`: "Worked so far" uses `new Date()` during render, so server and browser could disagree (hydration mismatch). | The hydration part does not apply: the Today card starts in the loading state on the server and gets punches only from the browser's fetch (`components/app/use-load.ts`). But the finding exposed a real fault: the value froze at the minute of the fetch. | Fixed: a timer advances it each minute while checked in. Test "advances the time worked each minute while checked in (CX-DASH-1)" failed without the fix and passes with it. |
| CX-DASH-1 #2 | Low | `dashboard-logic.ts:127` shows corrupted text between client and project names. | False positive: the bytes are UTF-8 `C2 B7` ("·"). Codex read the file through a cp1252 console. The component test and the screenshots show "·". | No change. |

CL-SH-1 (the Claude stand-in review of the top bar) stays as recorded; Codex raised nothing that it had missed.

## CX-PAY-1: Codex read-only review of payroll setup (IMP-078), 2026-12-12

`codex exec --sandbox read-only` over the uncommitted migration 00029, the payroll handlers, the CTC split, the tests, and the catalogue and guard changes. Result: **no serious findings.**

Codex saw no tenant-isolation or salary-access bypass. Revisions are protected by insert-only grants and the self-assignment checks, and uniqueness is enforced by a database constraint. The decimal parser's range fits `numeric(12,2)`, and the split arithmetic stays within int64. The catalogue tests raise expected counts without weakening their assertions. Nothing to change.

## CX-RUN-1: Codex read-only review of payroll runs (IMP-079), 2026-12-12

`codex exec --sandbox read-only` over the uncommitted migration 00030, the `payrun` computation, the run handlers, the contract and the tests. Result: **no serious findings.**

Codex found the tenant-scoped RLS, permission checks, maker-checker approval and run locking sound, and computation serialised on the run row before it reads inputs and replaces lines. Its one note: the API tests do not show an employee reading their own line after disbursal. Assessment: that access is pinned in `db/tests/59_payroll_runs.sql` (refused before disbursal, allowed after, others and another company refused). The employee-facing API comes with payslips (PAY-008), with its own test. Nothing to change.

## IMP-082 payroll setup (f3321b0, fc7da93), 2026-12-12

- **Codex: unavailable.** The Codex agent's shell refused every command, even `echo`, because the per-command environment set-up exceeds the Windows command-line limit (text hooks write to CLAUDE_ENV_FILE). Codex never ran; no Codex finding exists for this unit. The owner can fix it by shortening that set-up.
- **Fallback:** an independent Claude review (read-only, a separate agent) was requested under the owner's override. Its findings are assessed below once it reports.

Fallback review findings (independent Claude review, read-only), all assessed as valid and fixed test-first:

| ID | Severity | Finding | Fix | Evidence |
| --- | --- | --- | --- | --- |
| SR-082-1 | Medium | `GET /payroll/employees` admitted `payroll.settings.manage`, but RLS on `employee_salaries` does not. A settings-only user got 200 with every salary null ("No salary recorded"), the Salary structures page and menu item, and a history button that always failed with 403 | The endpoint, page and menu item need a salary code; Payroll settings stays reachable with settings alone | `TestPayrollEmployees` "settings alone read no salaries" failed with 200, then passes; `navigation.test.ts` asserts settings alone shows only Payroll settings |
| SR-082-2 | Low | A 422 on a revision with an unmapped pointer or code cleared every field error and showed nothing | Fall back to the general refusal message when no field matches | The `setup.test.tsx` refusal test failed on the old code (checked by restoring it), then passes |

## IMP-191/192 review and IMP-193, 2026-12-17

- **Codex: unavailable** (usage limit until 11 Jan 2027). Claude reviewer subagents (read-only) stood in; these are not independent reviews.
- **Review of IMP-191/192 (e7fe815, 8636f03):** M1 (the PF ceiling per run, not per member per wage month), L1 (an off-cycle run without the gender or the month's PT), L2 (missing tests), L3 (a branch-scoped `employees.bank.manage` holder sets the EPS membership). M1, L1 and L2 fixed in IMP-193; L3 kept as an agent default with its mitigations. See IMP-193 in `IMPLEMENTATION_DECISIONS.md`.
- **Review of IMP-193 (`ecc:code-reviewer`):** APPROVE, no Critical or High.

| ID | Severity | Finding | Fix | Evidence |
| --- | --- | --- | --- | --- |
| R-193-1 | Medium | The off-cycle loader never read the half-year's gross, so a half-yearly state's PT in the off-cycle projection used the month's pay alone | Read it as `computeRegular` does | `TestOffCycleHalfYearlyProfessionalTax` failed first (TDS ₹13,208, want nil), then passes |
| R-193-2 | Low | `PFAfter` works out the prior's figures with this run's EPS flag | Accepted: the EPS/EPF split is approximate only after a membership change within the month | KL-170 |
| R-193-3 | Low | `monthPaid` is company-wide, not per employee | Out of scope: unchanged since IMP-092/191 | None |

## IMP-187/188 EPF wage ceiling and split month, 2026-12-17

- **Codex: unavailable** (usage limit until 11 Jan 2027). A read-only Claude reviewer subagent (`ecc:code-reviewer`) stood in; it is a stand-in, not an independent review.
- **Result:** no Critical or High; one Medium and four Low. Each was assessed; the Medium and one Low were fixed test-first, three Lows are recorded as known limitations.

| ID | Severity | Finding | Fix | Evidence |
| --- | --- | --- | --- | --- |
| R-187-1 | Medium | A settlement in a split month after the regular run and an off-cycle run worked out the off-cycle run's raw wages from scratch, not after the regular run, and under-charged PF | When the month's regular run has PF wages, the off-cycle run's raw wages are the difference between the uncapped wages of both runs together and of the regular run alone | `TestSettlementNetsOffCycleHeadroomAfterTheMonthlyRun` failed first (1337.78 for 2333.33), then passed |
| R-187-2 | Low | `WithPFCeiling` returned the rules unchanged when a version with the same date and ceiling existed, even if a later coded version had a different ceiling | Return unchanged only when no later version differs | `TestWithPFCeilingEqualToAnEarlierVersion` failed first (25000 for 15000), then passed |
| R-187-3 | Low | "Closed" for the ceiling setting counts the last approved regular month only | Accepted for now | KL-178 |
| R-187-4 | Low | The ECR prints whole-rupee wages while EPS is worked on paise | Accepted: the CA confirms the rounding | KL-177 |
| R-187-5 | Low | The government EPS base fallback for lines stored before 00090 is per month, so a month mixing old and new lines may differ | Accepted: affects only lines from before the migration | KL-178 |

## IMP-194 demo data refresh and demo guide, 2026-12-17

- **Codex: unavailable** (usage limit until 11 Jan 2027). A read-only Claude reviewer subagent (`ecc:code-reviewer`) stood in. It is not an independent review. Its shell was refused, so it read the files but ran no `git diff` and no tests.
- **Result:** no Critical or High; three Mediums, all fixed; five Lows, two fixed and three accepted.

| ID | Severity | Finding | Fix | Evidence |
| --- | --- | --- | --- | --- |
| R-194-1 | Medium | The email-off and retention-off checks could pass with no settings row, and did not show that no mail was queued | They now require one row, off or with every period unset, and no email delivery that is not suppressed | `go test ./internal/serve` ok |
| R-194-2 | Medium | The guide said Nithya's first salary month is December; it is November (she joined on 30 November) | Guide corrected | `docs/demo/DEMO_GUIDE.md` |
| R-194-3 | Medium | Fixed work-from-home dates go stale when the demo is started later | Wednesday and Thursday pairs counted from the demo's today; the guide states the demo calendar (payroll, leave and the appraisal cycle stay in 2026) | `go test ./internal/serve` ok |
| R-194-4 | Low | The guide's September EPF figure was not asserted | Asserted: `19666.67` | `TestSeedDemoPayroll` ok |
| R-194-5 | Low | The delegation lasted 8 days, not a week | Now 7 days | seed |
| R-194-6 | Low | Asha's sign-in headroom is 9 of 10 in TestSeedDemo | Accepted; the guide warns the tester about the limit after start-up | None |
| R-194-7 | Low | The payroll seed's Asha session is near the 60 writes a minute limit | Accepted: the statutory numbers were moved to Priya's session to keep the margin; the tests pass | None |
| R-194-8 | Low | `9000000096` looks like a mobile number | Accepted: it is the browser seed's pattern (`90000000NN`) | None |

## IMP-198/199 security requests for role grants, 2026-12-18

Codex unavailable (usage limit until 11 Jan 2027). An `ecc:security-reviewer` subagent reviewed the uncommitted change read-only. It is not an independent review. No Critical or High findings.

- **M1 (fixed):** the list showed every company request, with the target's email, to a branch-limited holder of `access.roles.assign`. The user reads are branch-scoped (00018). The list now shows only the requests the viewer made, those about themselves, and those about people their scope covers (`current_user_covers_user`). Test 115 asserts it.
- **M2 (accepted, deliberate):** the person concerned sees their own pending grant request. Design 04-04 has the state "You are the person concerned", and the rejection already notifies them. KL-21's rule applies to containment (account-action) requests, not grants.
- **L3 (accepted):** `may_decide` also requires that the viewer is not restricted, which approval checks and rejection does not. A restricted administrator is therefore not offered Reject. This fails safe.
- **L4 (accepted):** cancelling also needs `access.roles.assign` in the API; a requester who lost it gets 404. This fails safe.
- **L5 (moot):** `role_grant_requests` references roles and users without cascade, so they cannot be deleted under a request.
- **L6 (fixed):** a missing body on approve or reject answers 422, not a nil dereference.
- **L7 (recorded):** the spec deviations (204, 409 `invalidated`) are in the as-built notes.

## Z-02 (D-04; KL-51, KL-53), 2026-12-20: self-review

Codex is unavailable until 11 Jan 2027, so this is a self-review of the diff.

- **R1 (checked):** a failure is noted inside the request's transaction and recorded after it ends, on the auth pool. A refusal rolls the transaction back, so recording inside it would be lost; recording after it also lets the lock revoke the very session the transaction held.
- **R2 (checked):** only wrong credentials are noted. A database refusal of a credential the API accepted (a step already used) is not counted again; the per-session limits still apply on top.
- **R3 (fixed during the unit):** the first draft let a sign-in within 10 minutes skip the password before enrolment. D-04 says the password is always typed again, so only a person without a password (Google only) relies on a recent sign-in.
- **R4 (fixed during the unit):** the audit rows were first written as unauthenticated, which the audit table's check refuses for these names. They are now written by `app.write_audit` with the person as the actor.
- **R5 (accepted):** a missing current password in `removeTotp` counts as a wrong one, as an empty attempt is still an attempt. This fails safe.

## Z-03 (D-36b; AUTH-002, AUTH-003), 2026-12-20: self-review

Codex is unavailable until 11 Jan 2027, so this is a self-review of the diff.

- **R1 (fixed during the unit):** the first rule required the hosted-domain claim to equal the email's domain. Google's `hd` names the Workspace organization's primary domain, so a person at a secondary domain carries a different one and would be refused. Both the email's domain and the claim must now be listed. This is equally safe: Google verifies the email, and a Workspace can only use a domain it has verified. Test 128 covers both cases.
- **R2 (fixed during the unit):** the table check function was at first executable by its owner only. Any write of the settings row by the app role then failed, which made even the old switch return 403. It is now granted to `acube_app`, the only runtime role that writes the row (tenant creation goes through a definer function). Test 10 lists it, and test 128 asserts the grant.
- **R3 (checked):** the company is never chosen by the domain. Sign-in finds the identity by issuer and subject first and checks that identity's company list. Linking uses the session's company, and an invitation uses its own company. Two companies may list the same domain without effect on each other (test 128).
- **R4 (checked):** every refusal at sign-in gives the one generic message. Nothing shows whether an account exists, is linked, or which check failed (TestGoogleSignInNeedsACompanyDomain).
- **R5 (checked):** the list is validated twice, in Go for field errors and in the database check. Changing it needs the all-branch settings scope, like the switch, and is audited as `organization.settings_updated`.

## Z-04 (KL-35, KL-40, KL-46, KL-47, KL-50, KL-54), 2026-12-20: self-review

Codex is unavailable until 11 Jan 2027, so this is a self-review of the diff.

- **R1 (checked):** a refund names the window its hit was counted in, so it never lowers a later window. A failed refund leaves the attempt counted and is only logged, so the request fails safe. Refunds run in a deferred function, which still runs after a handler panics (tested).
- **R2 (checked):** `Blocked` without a request ledger refuses with an error rather than counting silently. Every API request gets a ledger from the `/api/v1` middleware, and the platform zone is mounted there too.
- **R3 (checked):** the rehash proof is a second assertion, with its own id and context `rehash`. `auth_sign_in` requires context `-`, so the proof cannot open a session, and the sign-in assertion cannot rehash.
  - The power it grants is no wider than the sign-in assertion's: whoever can mint either can mint a re-authentication assertion and change the password.
  - The marker row that stops the password triggers is written only inside `auth_rehash_password`, in its own transaction, in a table no runtime role can touch. A caller cannot use it to change a password without the revocations.
- **R4 (checked):** the refusal floor applies only to refused password sign-ins. A correct password is not held back (tested), and a rate-limited 429 is not held either, since it reveals nothing about the account. The wait ends early if the request is cancelled.
- **R5 (accepted):** a compromised worker can still mark a queued job as running, since River needs that right. It then runs exactly the job the token was issued for, for that company and user, which is what a worker is for. It can no longer use a token outside its job.

## Z-05 (D-03; KL-18, KL-19, KL-24), 2026-12-20: self-review

Codex is unavailable until 11 Jan 2027, so this is a self-review of the diff.

- **R1 (fixed during the unit):** the old-address notice was first queued whatever the mailer key state. With no active key the encryption failed and the whole recovery returned 500 (seen in the Go test before it installed a key). The notice is now queued only while a key is active, as `app.notify` does; database test 130 covers both cases.
- **R2 (fixed during the unit):** the approver's `mayDecide` in the request list did not check the action's own permission, so an administrator without "Recover user accounts" would have been offered Approve and then refused. The list now also needs the action's code.
- **R3 (fixed during the unit):** a branch-scoped grant of the new permission would have reached people in every branch, because the account-action workflow checked only that the code was held. A recovery now also needs `app.current_user_covers_user`.
- **R4 (accepted):** an address already in use is refused with the same 22023 as a malformed one, and only after the permission, self and dominance checks. Sign-in emails are unique across companies (a person belongs to one company), so the refusal can show that an address exists somewhere. Invitations behave the same way already. Only a holder of a sensitive permission can ask.
- **R5 (checked):** a pending email change checks the address again at approval. An address taken while the request waited is refused, and nothing changes (test 130).
- **R6 (checked):** an email change voids unused password-reset links, which were sent to the old address, so the old mailbox cannot take the account back. The old-address notice carries no link and never names the new address.
- **R7 (checked):** the database requires `set_email` on every `change_email` restriction row, and the guard trigger now freezes it. Tests 32, 33 and 42, which wrote such rows directly, now supply the address; their assertions are unchanged.

## Z-06 (D-06; KL-6, KL-74), 2026-12-20: self-review

Codex is unavailable until 11 Jan 2027, so this is a self-review of the diff.

- **R1 (fixed during the unit):** the first draft also put `request_id` in the details of `user.enabled` and `user.disabled`. D-06 approves only `reason_code` for these names, and inventing an audit field is not allowed, so the request id is kept on the history row instead.
- **R2 (checked):** no caller can change a status without a reason. The two-argument `admin_set_user_status` is dropped, not overloaded, and the workflow's `reactivate` validates its change the same way. Database tests 19, 29, 30 and 31 were moved to the new form. Their assertions are unchanged, apart from two format-string calls in test 29, which now carry a reason so that the permission check they test is still the one that fires.
- **R3 (checked):** the note never reaches the audit log. Database test 131 and TestStatusReasons search all of a company's audit details for the note's text. The table has no runtime grants, so the note is read only through `app.list_user_status_changes`, which needs users.manage covering the person (ACB04 otherwise). The API answers 403 without users.manage and 404 outside the caller's branches.
- **R4 (checked):** a re-enable waiting for a second administrator keeps its reason and note in the request's `change`. They are recorded at approval with the requester as `changed_by`, because the requester gave the reason. The request list still shows only the address of an email change, so an approver does not see the note there; it appears in the person's history once approved.
- **R5 (accepted):** a request with no JSON body is 415 (the API's rule for every write), and an empty object is 422. TestStatusReasons asserts both.
- **R6 (checked):** a containment disable is recorded as `suspected_compromise`, which is what containment is for (v16 11.17). D-06's list includes the code.

## Z-07 (D-05; KL-10), 2026-12-20: self-review

Codex is unavailable until 11 Jan 2027, so this is a self-review of the diff.

- **R1 (fixed during the unit):** granting the Employee role at invitation made branch HR fail the dominance check when re-sending, because they cannot assign the Employee role's codes. Database test 132 found it. A re-send now skips dominance only when the invitee holds nothing but the basic Employee role, which the inviter could have created themselves. The test also checks that a re-send to an invitee holding the HR role is still refused.
- **R2 (fixed during the unit):** the API's 404 check used `current_user_covers_employee`, which knows only the current position, so a joiner who has not started was hidden from branch HR. `app.current_user_may_invite_employee` uses the invitation branch rule instead. It is bound to the caller's company; the branch helper, which takes a company id, stays owner-only.
- **R3 (checked):** branch HR cannot choose the address or create a free-standing account. The address and name come from the record. `admin_issue_invitation` with no user still needs all-branch scope (test 132).
- **R4 (checked):** the automatic grant never carries sensitive or delegating rights. If a company has added a sensitive code or a may-assign right to its Employee role, the invitation is still sent with no role, and granting follows the role rules with a second admin (test 132).
- **R5 (accepted):** the role is scoped to the employee's branch, so a new account's directory and holiday views start at its own branch. An all-branch administrator can widen it through the usual grant. Recorded as a DEFAULT under IMP-062.

## Z-08 (D-07; KL-7, 8, 9, 12 to 17, 20, 22, 23), 2026-12-20: self-review

Codex is unavailable until 11 Jan 2027, so this is a self-review of the diff.

- **R1 (fixed):** the containment notice first ran after `execute_account_action`, but `app.notify` reaches only active users, so a disabled target was never told. It now runs before the action, and test 31 checks the disabled target received it.
- **R2 (fixed):** the notice title "An administrator acted on your account" broke the catalogue rule that titles carry no identity or account words (test 84). It is now "A security action was taken on your sign-in".
- **R3 (fixed):** the Down section used `session_replication_role`, which the migration role may not set; the full suite's down step failed. It now disables the two tables' own triggers, as 00034 and 00037 do.
- **R4 (checked):** the platform log trigger passes only `{request_id}` and the company, and test 133 asserts that no second-admin platform row carries anything else. The trigger function is owner-only.
- **R5 (checked):** cancelling a fulfilled request reuses the void path, so the invitation, the grant and the authorization end together, under the company lock taken by the caller.
- **R6 (checked):** `second_admin_expiry_purge` takes the tenant row lock itself, because `lock_company_for_change` needs a bound session. It is granted only to `acube_worker` (test 133) and validates its limit.
- **R7 (accepted):** `account_changed` is detected at approval only (IMP-229 #8). Detecting it on every account change would need triggers on four tables, for a request that can never be approved anyway.
- **R8 (checked):** the Go conflict words map only `clearance_pending`; other conflicts keep their generic titles (TestOutcomeWords).

## Z-09a (D-08; KL-90 audit export, KL-27 exports), 2026-12-20: self-review

Codex is unavailable until 11 Jan 2027, so this is a self-review of the diff.

- **R1 (checked):** the export cannot be reached through its job arguments alone. `export_bound` takes the export from the table under the job binding, and requires the token's company, person and kind (test 134: another company's export is refused under a valid binding).
- **R2 (checked):** `start_export` checks `audit.export` for all branches, and `issue_job_token` checks the permission again. `bind_job` checks it a third time when the job runs, so a grant removed in between stops the export.
- **R3 (accepted):** the object is written before the transaction that records it commits. A failed commit deletes it, but a worker crash between the write and the commit leaves an unreferenced object. It has a random key and no file row, so no link can be issued for it. The window is one commit long.
- **R4 (checked):** CSV cells go through `reports.CSVField`, so formula-like names are neutralised (`TestAuditCSV`), and details stay one JSON field.
- **R5 (checked):** `export` is not an upload purpose (`TestExportFilesAreDownloadOnly`), so nobody can upload a file that the export read rule would then serve.
- **R6 (checked):** the start uses the contract's `export` rate limit (10 an hour per session), on top of the daily starts.
- **R7 (checked):** an export that never ran cannot hold a company's place for ever. The purge closes it after two job-token lifetimes, and the start does the same before checking.
- **R8 (fixed):** a failure recorded after the job's own transaction rolled back found the export still `queued`, so `export_job_fail` would have refused it. `export_bound` now accepts queued or running for a failure (test 134).
- **R9 (fixed):** `go build ./cmd/...` left an `api.exe` in `apps/api`; it was deleted, not committed.
- **R10 (fixed):** the stale-export close required `job_token_seconds`, so in a database without the approved values the whole maintenance purge failed (the jobs integration test caught it). The close now does nothing without the parameter: no token, and so no export, can exist then (test 134).
- **R11 (fixed):** making `fileId` nullable after deletion was reported as a breaking contract change. It stays required, and the download link answers 404 once the file is deleted.
- **R12 (fixed):** the demo and the browser tests serve the API without a worker, so Export CSV would have waited for ever there (a dead button). `apitest.StartWorker` runs only the export handler (`jobs.NewHandlerClient`: no purge and no periodic job, so seeded data is not changed). `ServeUntilStopped` starts it, and the journeys' administrator and the demo's Asha now hold `audit.export`, as the Organization admin role does.
- **R13 (fixed):** the architecture test keeps pgx inside the data-access and queue layers. The export job code moved from `internal/exports` to `internal/platform/jobs/exports`.

### Z-09b1 (saved-report export under D-08), self-review 2026-12-20 (Codex unavailable until 11 Jan 2027)

- **R1 (accepted, recorded):** the object is written before `app.record_export` runs. A refusal or an error deletes it. A commit that fails after the record succeeded would leave an object that no file row names. Storage serves only through a ready file row and a signed link, so such an object is unreachable. The trade-off is recorded in `exports.Record`.
- **R2 (fixed):** an import cycle (exports → reports → exports). The CSV helpers moved to `internal/platform/csvfile`.
- **R3 (fixed):** the report journey's reader lacked `reports.export`, so the real-API journey found no Export button. That is right for a viewer without the code, so the seed grants it.
- **R4 (checked):** `record_export` checks the export's permission itself (ACB04 without it), so a handler that forgot `module.Need` still could not record one. It takes the company and person only from the session binding. The checks it shares with `start_export` (one running export, daily starts) count both kinds.
- **R5 (checked):** `reports.view` alone gives no export, no audit row and no file (`TestSavedReportExport`, test 135).
- **R6 (removed dead code):** `decodeExport` and `downloadBytes` had no callers left. Their unit assertion went with them; no live behaviour lost a test.

### Z-09b2 (payroll files under D-08), self-review 2026-12-20 (Codex unavailable until 11 Jan 2027)

- **R1 (fixed):** `payroll.needAll(codes...)` passes when the caller holds any one of the codes, so a single call with both codes would have let `payroll.runs.manage` alone export. Each code is now checked by its own call, and the tests check that run management alone gets 403.
- **R2 (fixed):** the browser journey found a 500 for an ECR with no member line. Files must have content (`files_check`), so an empty file is not kept, and the answer carries the warnings without a file (IMP-232 item 5). Pinned by test 136 and `TestStatutoryOutputs`.
- **R3 (fixed):** the bank advice audit did not name its export, unlike the other exports. It now does, and `TestPayrollBankAdvice` checks it.
- **R4 (checked):** the bank advice answer no longer has account numbers. `adviceOf` in the test fails if one appears in the JSON. The audit records hold no number or pay.
- **R5 (checked):** a refused export (limit, running, rows) returns an error inside the transaction, so the batch it would have recorded rolls back. A retry still makes the same batch, because the batch is fixed by the first export that succeeds.
- **R6 (checked):** another company's user who holds both codes gets 404 for every file. `record_export` takes the company and person from the session binding only.
- **R7 (accepted, recorded):** the Form 130 draft is one export an employee, so year-end drafting hits the daily starts. This is recorded for the owner (IMP-232 item 10).
- **R8 (removed dead code):** `bankAdviceCsv`, `contentBytes`, `statutory-files.ts` and the `BankPayment` uses. The bank advice CSV's tests moved to Go (`TestAdviceCSV`).
- **R9 (fixed, existing flake):** the full database suite failed test 113, retention erasure, at 23:41 IST. Its two batch-limit passes ran at "now + 9 days" and "now + 9 days 1 hour", which after 11 pm IST fall on different company days. The passes are now anchored to midday and 1 pm Kolkata nine days on. The test passed alone at the same hour. The cause is the time of day, not 00114: the failing check counts retention passes by company day, and only the anchoring changed between the failing and the passing run.
- **R10 (fixed):** the full database suite failed test 58, which pins the payroll setup codes' default holders and sensitivity. Its holders check now leaves out the two export codes, because tests 25 and 136 pin their holders. Its sensitivity check now includes them.

### Z-09b3a (live report tabs' exports under D-08), self-review 2026-12-20 (Codex unavailable until 11 Jan 2027)

- **R1 (checked):** the export runs the same `…Of` functions as the GET, under the same binding, after the same `need` and `period` checks. An export therefore cannot show more than the screen does. `record_export` checks `reports.export` again (test 137).
- **R2 (checked):** the request carries only the report key, dates and filter IDs, never figures. The CSV is made on the server, so a browser cannot put rows into an export file.
- **R3 (fixed, in the test):** the daily-starts check first used a limit of 2 for a person who had made one export, so it could not fail. The limit is per person; the test now uses 1.
- **R4 (checked):** the audit names the export (entity `export`), as `audit.export_started` does, and keeps no figure or name. `TestReportExport` checks that the branch name is absent.

### Z-09b3b (payroll tables' exports under D-08), self-review 2026-12-20 (Codex unavailable until 11 Jan 2027)

- **R1 (checked):** each `…Of` function is the GET's former body unchanged, including its permission check, with its parameters passed in. The GET wraps it with the same audit as before. `TestPayrollRegister`, `TestPayrollReports`, `TestGratuityLiability` and `TestTaxDeclarationsReport` pass unchanged.
- **R2 (checked):** the export checks `payroll.reports.export` first, then the table's read access through the shared function. `TestPayrollReportExport` checks both refusals: the export code without read access, and read access without the code.
- **R3 (checked):** the CSV code adds amounts in paise with `ParseDecimal`, as the browser used BigInt. An amount that does not read is an error (500), never a zero.
- **R4 (decided):** the declarations' submitted day is India's, using a fixed +05:30 zone so no time zone database is needed. Recorded in IMP-234 item 3.
- **R5 (fixed, in the test):** my first integration test joined `export_jobs.id::text` to the uuid `entity_id`, and expected a header followed at once by a line end when the register header given was only a prefix. Both are corrected.
- **R6 (fixed, in the journey):** my new real-API check expected "4 rows" for two employees. The file has 3 lines after its header (two employees and the total), so the check now expects 3.
- **R7 (left, recorded):** `bank-advice.test.tsx`, `hold-release.test.tsx` and `settlements.test.tsx` still mock `download` from reports-client and check that it saved nothing. That function no longer exists, so those checks cannot fail. They are harmless and were left to keep the change small.
- **R8 (checked):** the moved CSV tests keep every web case:
  - the register's columns;
  - formula defusing and a branchless line;
  - an earning twice on one line;
  - the three refusals;
  - the journal's lines, its imbalance and its register check;
  - each report's rows.
  `csvfile_test.go` adds the CSV field rules that `reports.test.tsx` held.

### Z-09d (Active sessions on the audit log), self-review 2026-12-20 (Codex unavailable until 11 Jan 2027)

- **R1 (checked):** the link is shown on the same permission as its target tab (`users.view`). The target page checks access again, and the API's `listLiveSessions` checks scope, so the link grants nothing.
- **R2 (checked):** following the design over KL-90's wording: the design has an action, not a tab. Recorded in IMP-235.

### Z-09c (security alerts, D-08), self-review 2026-12-20 (Codex unavailable until 11 Jan 2027)

- **R1 (checked):** no alert carries a person, an address or a figure. Titles are fixed (test 84's rule); platform details hold kind, count and minutes; signals hash addresses (test 139).
- **R2 (checked):** one runtime role per function (test 10). The platform's unknown-account entry is its own wrapper over the internal `record_unknown_sign_in`.
- **R3 (checked):** the reporting runs after the request's transaction, on the auth pool, with `context.WithoutCancel`. A failure is logged, never answered, so a refusal answers the same with or without the alerts.
- **R4 (checked):** `app.notify` now wraps `app.notify_in` (the same body, generated from 00082's), so the email rules for existing notices are unchanged. The Down restores the original.
- **R5 (noted):** the binding-refusal unit test (TestTranslateMarksARowSecurityRefusal) was written after the code, not before it. The database and denial tests were written first.
- **R6 (noted, DEFAULT):** platform alerts reach the operators through the console and the platform audit log, not by email; no platform mail channel exists (IMP-236).

### Z-10 (mail skips, D-09), self-review 2026-12-20 (Codex unavailable until 11 Jan 2027)

- **R1 (checked):** the skip runs inside the claim, so a message queued before a suspension or a disable is still caught at send time (KL-44's case). A leased row is left to its lease.
- **R2 (checked):** 00118 was generated from 00108's claim and 00082's summary, so their other steps are unchanged. The Down restores both from the same text.
- **R3 (noted):** TestMailSkipsDisabledUsersAndSuspendedCompanies was first run with 00118 in place. The red-first evidence is test 140's.

### Z-11 (manager team view, D-01), self-review 2026-12-20 (Codex unavailable until 11 Jan 2027)

- **R1 (checked):** the view's columns are fixed in `app.my_team`'s result type, pinned by test 141, and the contract's `TeamMember` has `additionalProperties: false`. No forbidden field can reach the page without a migration and a contract change.
- **R2 (checked):** the reporting line is the one `bound_user_manages_employee` reads, with the same exclusive `effective_to`. Test 141 covers a line that changed today and one that changes tomorrow.
- **R3 (fixed while testing):** the manager could read a report's balance, but the row policies hid the report's adjustments and carried-forward lines, so the balance was wrong (an adjustment counted as 0). 00119 widens both read policies to direct reports, as `leave_requests` already was. Found by TestTheManagersTeamView.
- **R4 (fixed while testing):** the first contract enum left out `onboarding`, which a joiner who reports to the manager would have returned. `TeamMember.status` now uses the shared `EmployeeStatus`; test 141 covers a joiner and a leaver.
- **R5 (noted):** a manager without `leave.view` who asks for someone else's balances gets 403, not 404, as before this change: the permission check comes first.

### Z-12 (custom roles, D-02b; KL-88), self-review 2026-12-20 (Codex unavailable until 11 Jan 2027)

- **R1 (fixed while testing):** a first version made every role holding a sensitive permission require two-step. The full database suite then failed in about 40 files, and the rule would have changed the owner-approved default roles (Finance viewer). D-02b's rule sits within the custom-roles decision, so it now applies to custom roles; the default roles keep their settings, and an administrator may turn two-step on for any role (IMP-239 DEFAULT).
- **R2 (checked):** creating reuses `admin_request_role_change` for the base set, so the second approval, approver eligibility, version binding and audit are the existing, tested ones. The role starts empty, so a pending request grants nothing.
- **R3 (checked):** a custom key (`custom_` and 32 letters) can never equal a default role key. Module migrations backfill default permissions by key and do not filter on `is_system`.
- **R4 (checked):** retirement is enforced by triggers on `user_roles`, `role_permissions`, `role_change_requests` and `role_grant_requests`, so no path can grant or change a retired role.
- **R5 (noted):** TestCustomRoles was written after the handlers. The red-first evidence is test 142 and the web tests.
- **R6 (noted, DEFAULT):** details carry no version (last save wins); permission changes keep theirs.
- **R7 (tests changed by the decision, not weakened):** four existing tests changed because D-02b makes `users.manage`, `access.roles.assign` and `organization.settings.manage` sensitive:
  - tests 14 and 16 pin the reserved audit names (+ role.created, role.retired, role.updated);
  - test 20's trigger snapshot is now ABC for an admin-like role;
  - test 21's third role change gains Trigger C;
  - in test 24, the half of an admin-equivalent pair that holds only `access.roles.assign` is now a sensitive grant. It waits for approval (Trigger C) and is no longer kept. The probe showed the resulting requests, revocations and notifications, and the test asserts them.
- **R8 (fixed, found by the gates):** `check-permission-codes.mjs` read only the INSERTs that seed codes, so 00120's sensitivity UPDATE passed unseen. The three D-02b codes went into its design list first (red: three mismatches). The checker now applies `UPDATE app.permission_codes SET sensitive = ...` from later migrations (PASS: 27 sensitive).
- **R9 (fixed, found by the real-API journey):** the browser seed's administrator uses a test role that doesn't require two-step, so creating a role was refused (ACB04, shown as 404). Role administration rightly needs a two-step-verified session. The journey now signs in as its own seeded organisation administrator (`rolesadmin@`, fictional key `apitest.RolesAdminTOTP`) with an authenticator code. The access, security and security-requests journeys still pass with the extra administrator, as do the apitest and serve packages.
- **Gates run on the commit's tree (Z-13 work set aside):**
  - database suite exit 0, with test 142 and the four changed tests;
  - Go: all 67 integration packages (contract rerun after the createRole count), and `go vet`;
  - contract: bundle and check;
  - web: vitest 1608/1608, tsc, lint;
  - Playwright: mocked `access-pages` 42/42; real-API `custom-roles`, `access`, `security` and `security-requests`.

### Z-13 (KL-68 privileged invitee into enrolment; KL-62 QR code), self-review 2026-12-20 (Codex unavailable until 11 Jan 2027)

- **R1 (checked):** the QR encoder is new code on a security path, so it carries the most evidence:
  - values from the standard: the Reed–Solomon example, the format string with its BCH property, version 7 and the capacities;
  - an independent decoder in the test, which checks the syndromes of every block;
  - the real-API journey enrols from the shown key.
  A camera scan was not possible here (no decoder installed). It is listed for owner acceptance testing (IMP-240).
- **R2 (checked):** the QR code is drawn in the browser from the `otpauth://` link the page already received. No new call, storage or log carries the key.
- **R3 (checked):** `twoStepRequired` only informs the interface. The database still withholds every permission from an unverified privileged session (11.5), and `/setup/two-step` sends home anyone who does not need it.
- **R4 (fixed while testing):** the first fixture for the privileged invitee had a granter without the admin role, so the acceptance re-check (D-4) removed the grant. Found by asserting the grant before acceptance. The fixture now uses an administrator, as real invitations do. The test-only invite hook's `twoStep` grant is made by the company owner for the same reason.
- **R5 (test corrected, not weakened):** a new TwoStepSetup test expected the password step twice, while its mock answered "started" the second time. It now expects the enrolment step and two start calls.
- **R6 (noted):** the Go session tests were written before the Go change, but were first run after it (the template was being rebuilt). The red-first evidence is test 143 (missing function) and the web tests (missing modules and components).

### Z-20 (D-10 statutory values configurable, adviser confirm-and-lock; KL-153 formats), self-review 2026-12-20 (Codex unavailable until 11 Jan 2027)

- **R1 (checked):** a rule is checked three times: the web form per field, the API by strict decoding per family (`statutory.CheckVersion`: unknown fields refused, ranges, ascending bands), and the database (family name, tag, reason, an alternative for a C tag). The API sends the canonical JSON, and `TestCanonicalJSONMatchesPostgres` proves its fingerprint equals PostgreSQL's, so a confirmation names exactly the rule shown.
- **R2 (checked):** old runs keep their rules without a snapshot because no version may start on or before the last closed payroll month (db 144, TestStatutoryRulesAreVersionedAndConfirmed: a December Karnataka PT version leaves November at Rs 200). Stored run lines are never recomputed after approval.
- **R3 (checked):** tenancy. The three tables have no grants; every read and write goes through definer functions bound to `app.current_tenant_id()` with tenant policies; db 144 and TestStatutoryRulesStayInTheirCompany / TestStatutoryFormatsAreConfirmedByTheAdviser show company B never sees company A's versions or confirmations.
- **R4 (checked):** `payroll.statutory.confirm` is sensitive and assignable only by an organization administrator; a custom role holding it requires two-step (Z-12). A locked family refuses the payroll settings holder in the database (ACB04) and the API (403 `statutory_rule_locked`).
- **R5 (fixed while testing):** the full payroll package run found the ECR and other statutory exports answering 500: the company's rules were read while the run lines' cursor was still open on the same transaction. The rules are now read before the lines query (TestStatutoryOutputs and the EPS/PF ceiling tests pass).
- **R6 (fixed in review):** the payroll settings page showed Loans and Reimbursements to an adviser who holds only the confirm permission; they are now shown only with the settings or salary permissions.
- **R7 (noted):** red-first evidence: db 144 (missing permission, then missing format functions), `TestDefaultsSeed`, the spec tests, and the file-format screen tests went red first. The first six statutory-rules screen tests were written before the screen but their red run was not captured. The Go format test's first run failed to build (the generated handler was missing) rather than failing an assertion.
- **R8 (fixed, pre-existing):** three rows of REQUIREMENTS_IMPLEMENTATION_MATRIX.csv (AUTH-013, RBAC-003, SCOPE-003) had unquoted commas and 11 or 12 columns; requoted to 9 columns with the text unchanged.
- **R9 (tests updated, not weakened):** the catalogue counts in db test 58 and Go TestPermissionsAndRoles now include `payroll.statutory.confirm` and assert that it is sensitive. Gates: database suite PASS; Go full suite 67 packages ok (access rerun after the count change); contract checks PASS; vitest 1,639; tsc and lint clean; mocked statutory specs 30 passed (every size and theme); real-API payroll and statutory journeys 12 passed; data dictionary and sqlc PASS.

### Z-21a (D-10 old-regime deductions in TDS; KL-104 resolved, KL-112 part), self-review 2026-12-20 (Codex unavailable until 11 Jan 2027)

- **R1 (checked):** the submission copy trigger copied by position (`SELECT (v).*`); adding columns to both tables would have kept the order only by luck. It now names every column (db 72, 83, 145 pass).
- **R2 (checked):** older clients and stored declarations without the new fields: the contract makes them optional on writes and the API fills nil amounts and false flags; the web form fills them on load (`withOther`) and the payroll sheet reads them with defaults (declaration.test and declarations.test fixtures without the fields still pass).
- **R3 (checked):** an absent limit gives no deduction (the side that deducts more tax), so a company version made before 00123 never deducts more than intended; the rules screen shows "None set: no deduction".
- **R4 (checked):** the deductions apply only under the old regime (engine, Form 130 test with the new regime) and the proof rule caps each at its verified amount once proofs are due.
- **R5 (fixed while testing):** the first HRA integration test compared November's TDS and found it equal under both rules: spreading the year's tax makes November's share independent of October's exemption when October itself was taxed on its own split. The test now compares the year's tax (October's TDS plus five of November's), which differs by exactly ₹9,360 under the new rule and not at all under the old.
- **R6 (tests updated, not weakened):** the payrun `lakh()` fixture gained the HRA and Basic its seven paid months paid (it had only the months); TestTaxDeclarations counts the extra save it now makes (three saves); TestTaxProofs expects ten sections; the CSV tests expect the new columns.
- **R7 (noted):** red-first evidence: db 145, the statutory, payrun, filings and estimate tests, and the declaration, proofs, report, logic and rules-spec web tests went red first. The payroll sheet's flag display was written before its assertion. A full Go run started before the HRA change was invalid (it compiled mid-edit) and was rerun.
- **R9 (fixed in review, pre-existing):** the rent step's city choice listed four metro cities and named Bengaluru as a 40% city, contradicting the researched rule (eight 50% cities, PAYROLL_STATUTORY_SOURCES.md section 1); an employee in Bengaluru would have understated the exemption. The choice and the contract now list the eight (declaration.test red first).
- **R8 (open for the adviser):** the "up to" reading of s.127 and the single 10% limit of s.133 are defaults; Basic for the HRA exemption is the wages-class earnings.
- **Gates (run 2026-12-20):** database suite ALL PASSED (145 included); data dictionary, sqlc (141), tenant filter, permission codes (64, 28 sensitive) and audit actions PASS; contract checks PASS; go vet (both tags) clean; Go full suite 67 packages ok; vitest 1641/1641; tsc and lint clean; mocked e2e payroll-pages, tax-proofs-pages and statutory-rules 78 passed (declaration rerun 12 passed after the city change); real-API payroll, tax-proofs, statutory-filings and statutory-rules 8 passed.

### Z-21b (ESI coverage to the period's end, disability ceiling, low daily wage; KL-101 part), self-review 2026-12-20 (Codex unavailable until 11 Jan 2027)

- **R1 (checked):** the continuation reads the salary in force on the period's first day or the joining day, and approved regular runs earlier in the period (tenant-bound queries under the run's transaction and policies); off-cycle runs still take no ESI (KL-101).
- **R2 (checked):** a rise above the ceiling from November keeps ESI on the actual ₹22,000 (TestESICoverageLastsToTheContributionPeriodsEnd fails without the loader: ESI 0.00); the payroll person above the ceiling from April stays uncovered.
- **R3 (checked):** the low daily wage compares gross × 10 with the limit × paid tenths, so the average is never rounded; with no day paid there is no exemption. An absent limit means no exemption.
- **R4 (fixed in review):** the rules screen's empty wording read "no deduction" for the ESI limit; each optional field may name its own ("None set: no exemption"), test red first.
- **R5 (record corrected):** IMP-241's "19 rows" was wrong; the seed has 17 versions (db 146).
- **R6 (open for the adviser):** the disability ceiling by the PT class, rule 19(2)'s employer share and ESI on arrears are defaults.
- **Gates (run 2026-12-20):** database suite ALL PASSED (146 included); data dictionary, sqlc, tenant filter, permission codes and audit actions PASS; contract checks PASS; go vet (both tags) clean; Go payroll packages (7) and contract ok; vitest 1642/1642; tsc and lint clean; mocked statutory-rules 12 passed; real-API statutory-rules, payroll and statutory-filings 6 passed. The full Go suite runs at the end of Z-21.

### Z-21c (PF options: higher wages, higher pension, deferred pension, EPS check; KL-163, KL-179), self-review 2026-12-20 (Codex unavailable until 11 Jan 2027)

- **R1 (checked):** without an option `HigherWagesPF` returns the capped result unchanged, and the loaders' switch from PF wages to EDLI wages for the capped prior is equal for every line without an option (EDLI wages are the PF wages; a line before 00087 is coalesced) — the whole payroll and settlement suites pass unchanged.
- **R2 (checked):** a second run of the month charges only what the full wages add (TestPFOnHigherWages, off-cycle TestPFOptionsInTheRun), as PFAfter charges the headroom.
- **R3 (checked):** the settlement's uncapping (IMP-187) now reads EDLI wages, so a joint member's full PF wages are not mistaken for capped ones; red confirmed without the step.
- **R4 (checked):** the options are tenant- and scope-bound as the membership (00085's policies; the payroll function binds all-branch run readers and the company); audited with the values only; the fingerprint of a record without an option is unchanged (db 147 part 3), so no computed run turns stale by the migration.
- **R5 (fixed in review):** the existing ceiling test asserted the PF version's tag `P`; the version is now `C`, and the test compares with the coded version itself (stricter).
- **R6 (open for the adviser):** the 9.49% reading, admin charges under para 19 and the 12% rate on the full wages are defaults (IMP-244).
- **Gates (run 2026-12-20):** database suite ALL PASSED (147 included; the function and audit inventories of tests 10 and 16 gained the new names, and the catalogue fingerprint is now 606); data dictionary, sqlc, tenant filter, permission codes and audit actions PASS; contract checks PASS; go vet (both tags) clean; Go payroll (7 packages), settlement, employees, contract and apitest ok; vitest 1645/1645; tsc and lint clean; mocked employees-pages, statutory-rules and payroll-pages 102 passed; real-API employees, payroll, statutory-rules and statutory-filings 8 passed. The full Go suite runs at the end of Z-21.

### Z-21d (closed months; Form 130 period, address and order; KL-164/170/177/178 under D-10), self-review 2026-12-20 (Codex unavailable until 11 Jan 2027)

- **R1 (checked):** the closed-month function is the one every payroll area uses (`policy_closed_through`), so the PF ceiling setting and the statutory rules follow it; db 148 checks an approved off-cycle run, a draft and another company. The payroll suite passes unchanged.
- **R2 (checked):** the Form 130 subtotals agree with `AnnualTax`: salaries = salary less standard deduction, professional tax and HRA; gross total adds other income and takes the home loan within its cap; total income is the tax computation's own figure (TestForm130PeriodAddressAndOrder, both regimes).
- **R3 (checked):** the employee's address goes only into the draft for holders of the Form 130 export permission (all-branch payroll), as the certificate itself carries it; no new endpoint exposes it.
- **R4 (honest status):** KL-156 is partly resolved (F3 moves to Z-28); KL-162 moves to Z-28 and stays Open until then.
- **Gates (run 2026-12-20):** database suite ALL PASSED (148 included); data dictionary, sqlc, tenant filter, permission codes and audit actions PASS; go vet (both tags) clean; Go payroll (7 packages), settlement, activity, attendance and reimbursements ok (the packages that read closed months). No contract or web change.

### Z-21e (Form 124 particulars; landlord-PAN threshold), self-review 2026-12-20 (Codex unavailable until 11 Jan 2027)

- **R1 (checked):** a PAN never leaves the server in clear: the write field is always null on a read, the masked field is ignored on a write, the audit records no values, and the test proves the ciphertext does not contain the PAN and opens only under its own party's context.
- **R2 (checked):** "left out keeps" works because the upsert does not name the PAN columns; the PAN update runs only for a PAN given (`writePartyPANs`). An empty string removes both the ciphertext and the last five (the pair check in 00127 enforces both or neither).
- **R3 (checked):** the submission snapshot copies the ciphertext, and the context binds the employee and the year, not the row, so the copy opens (Z-28 will open it).
- **R4 (checked):** the particulars are read from the latest submission (what runs use), not the working copy, so the reviewer sees what was declared.
- **R5 (fixed in the run):** the Remove link used `text-ac-primary`, which failed colour contrast in dark mode (axe in the e2e). It now uses `text-ac-link` with a focus ring.
- **Gates (run 2026-12-20):** database suite ALL PASSED (149 included); dictionary, sqlc, tenant filter, permission codes and audit actions PASS; contract ALL PASSED; go vet (both tags) clean; Go payroll (7 packages), contract and apitest ok; vitest 1649/1649; tsc and lint clean; mocked payroll-pages, tax-proofs-pages and statutory-rules 96 passed (the declaration spec failed on contrast first, then passed); real-API tax-proofs, payroll and statutory-rules 6 passed.

### Z-21f (a proof per 80C item; the earlier employer's tax), self-review 2026-12-20 (Codex unavailable until 11 Jan 2027)

- **R1 (fixed in the run):** a proof of the 80C items as one, made before 00128, could not be submitted again after payroll asked for more, because the API refused the item `all` outright. It is now refused only when no such proof exists (TestTaxProofItemsLegacyAll).
- **R2 (checked):** the database refuses a new `all` proof (the check trigger, 23514) and an item on any section but 80C (the item check), and the item never changes (the guard keeps it; the app has no UPDATE grant on it). One proof per section and item (the new unique key); concurrent first submissions still give one proof (the ON CONFLICT names the item).
- **R3 (checked):** the 80C cap still applies to the sum: runs add the verified items into the one 80C figure before the cap.
- **R4 (checked):** the earlier employer's tax is credited as verified under both regimes only once proofs are due (the same switch as every other proof); before then the declared amount counts, so no earlier run changes. TestTaxProofsInTDS now expects this (a deliberate change of behaviour, recorded as a DEFAULT in IMP-247).
- **R5 (checked):** the migration's one-time update of existing 80C proofs to `all` runs with the log trigger off, so no false status change is logged; its Down restores the old functions, key and checks (NOT VALID for proofs made since).
- **R6 (fixed in the run):** the demo seed proved 80C as one total; it now submits a proof per declared item (Asha's PPF, life insurance and ELSS, verified at the same ₹1,25,000; Arjun's PPF and tuition, under review), and the demo test expects the eight proofs. Test 83 inserts its 80C proof with the item `ppf`, the only 80C item it declares; the catalogue counts the new overload (606 to 607). The Down restores the one-proof-per-section key (checked: Down then Up on a scratch copy).
- **Gates (run 2026-12-20):** database suite ALL PASSED (161 files, 150 included); dictionary, sqlc 141, tenant filter, permission codes 64 and audit actions PASS; contract ALL PASSED (breaking-change check included); go vet (both tags) clean; Go payroll (7 packages), contract, apitest and serve (demo) ok; vitest 1652/1652; tsc and lint clean; mocked tax-proofs-pages 18 passed; real-API tax-proofs 2 passed.

### Z-21g (tax proof notices, reminders and Push to payroll), self-review 2026-12-20 (Codex unavailable until 11 Jan 2027)

- **R1 (fixed in the run):** "Push to payroll" first checked its two permissions with one `needAll` call, which accepts any one of the codes, so a proof reviewer without payroll.runs.manage could compute runs. Each code is now checked on its own; the test proves a reviewer without run access gets 403.
- **R2 (fixed in the run):** the reminder's advisory lock passed the year where Postgres expected text (pgx could not encode it); the year is now cast as an integer.
- **R3 (checked):** a notice's title never carries the reason or an amount (the catalogue's title rule, and the test looks for the reason's words); the reminder's only parameter is the due date, which app.notify checks.
- **R4 (checked):** reminders are serialised per company and year (an advisory transaction lock) before the one-a-day check, so two clicks cannot both send. The recipients are worked out under the caller's row security (the reviewer reads every declaration and proof with an all-branch grant).
- **R5 (checked):** the push recomputes only computed, unapproved, non-settlement runs of the tax year whose declarations changed, through the same `compute` as the run screen, under row locks; approved runs are never touched.
- **R6 (fixed in the run):** test 83 listed the tax_proof audit names as they stood before 00129; it now expects the two new ones. The data dictionary groups `tax_proof_reminders` with the declarations and classes it personal, as the other reminder tables.
- **Gates (run 2026-12-20):** database suite: 161 files passed and 83 failed on the stale audit list; after the fix 83, 151, 16 and 10 passed on their own; dictionary (and its unit test), sqlc 141, tenant filter, permission codes 64 and audit actions PASS; contract ALL PASSED; go vet (both tags) clean; Go payroll, activity, contract and apitest ok; vitest 1655/1655; tsc and lint clean; mocked tax-proofs-pages 18 passed; real-API tax-proofs 2 passed.

## Z-21 close: the full Go suite (2026-12-20)

`go test -tags integration -count=1 -p 1 ./...` in `apps/api` after Z-21g (`d16e69f`): 67 packages ok, 12 with no test files, none failed (payroll 414.7 s). Z-21 is done. Codex is unavailable until 11 Jan 2027, so there is no Codex review of this run.

## Z-22a and Z-22b: gratuity at settlement and the company's gratuity settings (2026-12-20)

Codex is unavailable until 11 Jan 2027, so this is a self-review of the diff (IMP-249, IMP-250; migrations 00130 and 00131).

- **Employment type on Edit details.** Changing the joining date and the contract's end in one request could pass through a state the database refuses (`employees_contract_ends_check`). The handler checks the final state first (422 `/contractEnds`). It then writes the employment first when the new end is valid under the old joining date, and the record first otherwise. Either order is valid when the final state is (TestEmploymentType: back to full-time with a later joining date). Leaving a fixed term clears the end even when the request does not send it.
- **Forfeiture.** Validated before anything is computed: a termination only, a known s.53(6) ground, a reason of 3 to 500 characters, an amount of at least 0. The engine refuses more than the gratuity, answered as 422 `/gratuityForfeiture/forfeited`. Each computation with a forfeiture is audited with the ground only, never the reason. Computing again with no input keeps the stored entries, and any input replaces all four, as the contract says.
- **Interest.** Simple interest from the gratuity due date (LWD + the due days) to the run's pay date, on the gratuity actually paid (after forfeiture), rounded to the rupee. It is not paid when coverage is off or the gratuity is under review. It is an earning, but `TaxableIncome` does not count it (engine test). The rate is the company's setting, with the source "Company setting".
- **Coverage.** When coverage is off, the engine moves gratuity to an info line (`GRATUITY_NOT_COVERED`, outside gross) with the amount worked out. The settings handler refuses off without a reason, clears the reason when coverage is back on, and audits only a real change of coverage.
- **Peak headcount.** `app.gratuity_peak_headcount` runs on every settings read. It returns null for callers without all-scope `payroll.settings.manage`, so the CTC and pay-cycle readers that share `readSettings` see null and no count. It is cheap at the expected size (one count per joining day in the window).
- **Report.** The type is today's, not as of `asOf` (recorded in IMP-249). The CSV gains a "Type" column (Permanent, Fixed-term, Intern) after the name. The CSV unit and export tests are updated test-first.
- **No findings left open.**
- **Gates run (2026-12-20):**
  - Database suite: 164 passed.
  - Contract checks passed; sqlc, query, permission and audit checks passed.
  - Go: `go vet` clean. The integration packages settlement, settlementdoc, employees, contract, serve and payroll with its subpackages: all ok.
  - Web: vitest 156 files, 1665 tests passed; tsc and lint clean.
  - Mocked e2e: employees, payroll setup, settlements and payroll pages, 120 passed.
  - Real-API e2e: payroll, salary template, employees and exits, 8 passed.

## Z-22c: family members and nominations (2026-12-20)

Codex is unavailable until 11 Jan 2027, so this is a self-review of the diff (IMP-251; migration 00132).

- **Shares.** The API refuses a purpose's shares unless they add up to exactly 100 (in hundredths, so 33.33 + 33.33 + 33.34 passes). The statement trigger of 00132 checks them again, whoever writes. A save deletes the purpose's nominees and inserts the new ones in one statement, so the trigger sees the whole set.
- **Concurrency.** Two saves of the same person and purpose at once would both delete and then collide on the unique nominee key (a 500). An advisory lock per person and purpose serialises them. A member removed while someone else nominates them hits the foreign key; that is answered as 409 `nominated`, as the pre-check is.
- **Minors.** "Under 18" is worked out from the date of birth on the company's today, never a toggle. A minor needs a guardian's name and relation (422 on the nominee's field).
- **Wording against the research.** The settlement first said a minor's share is paid "through the guardian". Gratuity research section 1 (s.53(2) third proviso, r.31) says it is deposited with the competent authority. Corrected, with its test.
- **Access.** Records viewers read, records managers change and verify, the employee changes their own; never verify one's own (403 `own_record`; the filing policy of 00132 again). The settlement nominees come from `app.gratuity_nominees`, for payroll and exit managers only. Audits carry field names and the purpose, never a name (asserted).
- **Accessibility.** The facts are lists, not definition lists (axe). The nominee buttons' names start with their visible text ("Add" or "Change"; axe label-content-name-mismatch in the e2e run).
- **No findings left open.**
- **Gates run (2026-12-20):**
  - Database suite: all passed (165 PASS lines, with 154); data dictionary regenerated.
  - Contract checks passed; sqlc, query, permission and audit checks passed.
  - Go: `go vet` clean (both tags). Integration employees, payroll with its subpackages, settlement, settlementdoc, serve and contract all ok. The contract's Idempotency-Key count rose to 62 for the two member adds.
  - Web: vitest 157 files, 1675 tests passed; tsc and lint clean.
  - Mocked e2e: family 12, employees pages and settlements pages 60, all passed.
  - Real-API e2e: family (new) and employees, 4 passed.

## Z-23: payroll corrections, late unpaid leave, decreases, arrears split, revision parts, pay date (2026-12-20)

Codex is unavailable until 11 Jan 2027, so this is a self-review of the diff (IMP-252 to IMP-256; migrations 00133 to 00137).

- **Pay date (Z-23a).** `app.payroll_pay_date_of` looks back at most 31 days for a working day, so a company with every day off still ends. The last-working-day rule keeps to its month as before. Branch calendars do not move the company's one pay day (D-16 (8)).
- **Sign discipline (Z-23b, Z-23c).**
  - Negative amounts are allowed only where decided: `LOP_ADJ` and `SAL_REC` earnings, late-leave rows and arrears rows. Each has parts of the row's sign within it, checked in the engine (`signedParts`) and again in the database.
  - The line checks of 00036 still keep the regular pay left after charges at zero or above.
  - The web's paise helpers mishandled negatives (`paise("-3225.81")` read −3,224.19). Fixed, with a test.
- **Caps.**
  - Charges and recoveries share one room: half the net without them, and the month's regular pay. The room is worked out by computing the line again without the charges, which is pure and so safe to repeat.
  - A capped charge scales its parts in proportion, in big integers so no product overflows.
- **Carry-forward.**
  - Only what was applied is stored, with the prior total it assumed. The next run works the month out again.
  - Approval refuses a stale prior, in the API (409 `leave_adjusted`, `arrears_changed`) and in the database, under the company's arrears lock.
- **Settlements (Z-23f).**
  - The settlement passes the adjustments into the payroll engine's final month, and skips them in the double-payment netting, as it does arrears.
  - What the cap leaves is receivable, not silently dropped (DEFAULT for the adviser).
- **Keys and names.**
  - Payslip rows were keyed by code. Two months of late leave or arrears share a code, so rows are now keyed by code and name (a React duplicate-key warning, caught by a test).
  - The year-to-date report keeps one row per such code.
- **Tests the decisions changed.** These were changed because D-16 replaced IMP-093's rules, not to get a pass. Each change is recorded in IMP-254 and IMP-255 and in comments at the tests.
  - `TestArrearsNeverRecoverADecrease` became `TestArrearsRecoverADecrease`.
  - `TestComputeRefusesNegativeArrears` became `TestComputeRefusesEmptyArrears`.
  - The single "Salary arrears" expectations in `TestComputePaysArrears` and `TestArrearsFromBackDatedRevisions`.
- **Known interaction, recorded in IMP-253.**
  - Late leave is charged at the salary the month was paid from. When a back-dated revision also changes that month, the arrears weight the new revision by the paid days as paid; the leave days are then priced at the old rate.
  - The HRA exemption uses HRA and basic as paid.
- **No findings left open.**
- **Gates run (2026-12-20).**
  - The full database suite: ALL DATABASE TESTS PASSED, 159 tests with 00137.
  - Data dictionary, sqlc, query, permission and audit checks: PASS. Contract checks: PASS. gofmt and go vet, with and without the integration tag: clean.
  - Go integration packages payroll/..., settlement, contract and serve: all ok.
  - vitest: 160 files, 1682 tests passed. tsc and lint: clean.
  - Mocked e2e (payroll pages, settlements pages, payroll setup pages, `--workers=1`): 78 passed.

## Z-24: a CTC under a statutory change, and the disability ESI ceiling (2026-12-20)

Codex is unavailable until 11 Jan 2027, so this is a self-review of the diff (IMP-257, migration 00138).

- **Disclosure.** `app.payroll_esi_disabled` returns only the employees who are persons with a disability, not the PT class, and only to holders of the salary or run permissions across all branches in the caller's company (db 160 checks another company and another permission). The PT class table stays unreadable to salary managers.
- **Trusting the client.** The confirmation sends only employee IDs. The server works the review out again in the same transaction and refuses anyone not on it (409 `review_changed`), so a stale screen cannot revise a salary the rules no longer change, or at a gross the client computed.
- **Self-revision.** One's own row is listed but refused on confirm (403), as in a manual revision. The UI leaves it unticked and disables its checkbox.
- **Concurrency.** Each revision goes through the shared `insertSalary`, with the employee salary lock and the one-revision-per-date check, so a manual revision on the same date racing the bulk one gets 409 `revision_exists` and the whole confirmation rolls back.
- **Rule dates.** The review splits at the change date by the same `split` a manual revision uses (the PF ceiling in force at the month's end, ESI by contribution period), so the revision equals what recording it by hand would give. The test's first dates were wrong (I assumed the PF ceiling changed in November; 00090 has it from 17 Sep 2026). The test was corrected to the real date; the code was right.
- **Cost.** The review reads each listed person's salary lines and component classes with a query per person. That is acceptable for a company-sized list on a rare action; there is no N+1 in the monthly run.
- **Refactor.** `insertSalary` was extracted from `CreateEmployeeSalary` without changing behaviour; TestSalaryWithEmployerCostsInCTC and the salary tests pass.
- **No findings left open.**
- **Gates run (2026-12-20).**
  - The full database suite: 159 of 160 passed. Test 16 failed only on its audit-action allowlist (the two new actions); after adding them it passes alone, and so does 160, on the same schema.
  - Data dictionary, sqlc, query, permission and audit checks: PASS. Contract checks: PASS.
  - gofmt and go vet, with and without the integration tag: clean.
  - Go integration packages, run one at a time after a run was stopped for low memory: payroll, loanplan, structure, payrun, settlement, contract, employees and serve, all ok. TestIdempotentOperationsComeFromTheContract counts confirmCtcReview, an inventory change with a comment.
  - vitest: 161 files, 1685 tests passed. tsc and lint: clean.
  - Mocked e2e payroll setup pages, with the new tab, `--workers=1`: 12 passed.

## Z-25: loans on the reducing balance, recovery at exit and the cheap-loan perquisite (2026-12-20)

Codex is unavailable until 11 Jan 2027, so this is a self-review of the diff (IMP-258, migration 00139).

- **Money arithmetic.** The schedule and the perquisite work in paise with integer or `big.Rat` arithmetic, rounding half up to the paisa; the instalment stays the plan's whole-rupee figure and the last instalment takes what is left, so a schedule always sums to the plan's total (unit tests check rows, the last row and the sum).
- **Early repayment.** `DueBy` reads the schedule, not the proportional split. What a borrower owes on settling can be higher than before D-17 (interest on the reducing balance is front-loaded); TestDueWhenSettling was updated with a comment naming the decision. Never more than the plan has left.
- **Settlement.** Interest runs to the last working day as its share of the month's days; the receivable and its alert need no new permission: the alert goes to holders of `exits.manage` other than the approver, and its title carries no amount or name (Go test checks both).
- **Perquisite.** Valued only with a benchmark rate entered: the default has none, because SBI's rate could not be read from SBI, so nothing is taxed on an invented rate. The threshold is tagged secondary. The family goes through the same versioning, closed-month and confirmation path as the others; the contract's family pattern and the database CHECKs on both tables were widened together. A null benchmark is refused (422), so stored rules hold the key or leave it out.
- **Found in self-review and fixed.**
  - Form 130 worked out the earnings not taxable as gross less taxable pay, which the perquisite (taxable, not paid) would have pushed below zero. Part C now shows the perquisites apart, as section 17(2) (TestForm130LoanPerquisite, red first).
  - The schedule's table scrolled sideways in a container the keyboard could not reach on a phone (axe `scrollable-region-focusable` in the mobile browser runs). It now uses the shared `ScrollRegion`.
  - The Go template built before the seed lost its `null` made computes fail (500); rebuilt, and the cause confirmed as the stale template only.
- **Left to Z-25d (recorded in the backlog and IMP-258).** The medical-treatment exemption (Rule 18 diseases; secondary sources) and a settlement's part-month perquisite.
- **Gates run (2026-12-20).**
  - The full database suite: 160 of 161 passed. Test 146 failed only on its count of default rule versions (18 with the new family); updated with a comment, it passes alone. 161 passed (red before 00139).
  - Data dictionary, sqlc, query, permission and audit checks: PASS. Contract checks: PASS.
  - gofmt and go vet, with and without the integration tag: clean. Go unit tests: all packages ok.
  - Go integration, one package at a time: payroll (242s, after the template rebuild), loanplan, payrun, statutory, filings, structure, settlement, contract, serve, cmd/api, activity and authn: ok.
  - vitest: 162 files, 1690 tests passed. tsc and lint: clean.
  - Browser (mocked API, `--workers=1`): payroll pages, loan settings, statutory rules, settlements and statutory filings, 106 passed and 2 failed (the mobile schedule finding above); after the fix the loans test passed on all 6 projects.

## Z-25d: the loan perquisite's medical exemption and a settlement's part month (IMP-259), self-review 2026-12-20

Codex unavailable until 2027-01-11; self-review of the diff.

- **Security and tenancy.** `loan_perquisite_terms` is tenant-scoped, under row security: payroll readers or the borrower may read; writing needs `payroll.salary.manage` in every branch. The definer trigger refuses terms on one's own loan (55000), and the handler refuses with 403 before the database does. Rows are never deleted or truncated. The write is audited (`loan.perquisite_terms_set`), and the contract marks it sensitive. Insurance above the principal is refused in the handler (422) and in the trigger (23514).
- **Correctness.** A medical loan is valued on min(balance, insured). The whole balance still counts towards the threshold, a conservative DEFAULT recorded for the adviser. The settlement prorates the month's value by the last working day over the month's days (half up, `PartOf`). It adds the value to taxable income and stores it on the line, so Form 130 picks it up. When no rule applies, the value is zero (ErrNoRule).
- **Data migration.** 00140 adds `medicalExempt: true` to every company's loan_perquisite version, so the strict decoder accepts the old rows. Its Down removes the key.
- **Contract.** `perquisiteTerms` is required (nullable) on Loan, an additive response field. The breaking-change check passed. The settle text is corrected for D-17 (4).
- **UI.** "Tax terms" sits beside Settle early, for deciders only. The insurance field is disabled until medical is ticked. The reason is 3 to 300 characters. Refusals show in the dialog.
- **Findings.** None open.

## Z-26a: business limits on claim types (IMP-260), self-review 2026-12-20

Codex unavailable until 2027-01-11; self-review of the diff.

- **Security and tenancy.** The new columns sit under the existing row security and column grants. The app may insert only `quantity` and update only the two reasons. The definer trigger copies the rate from the claim's own type in the same tenant, and fixes the quantity, the rate and each reason outside its own step. The excess is a generated column, so no client can set it.
- **Correctness.** The excess is computed the same way in Go (claimplan.RateExcess, half up) and in SQL (round(rate × qty, 2)). The response reads it from the database. A claim is never refused for an excess; the claim types' yearly and monthly limits still refuse. The manager's comment for an excess must be 3 to 300 characters, matching the CHECK.
- **Contract.** `businessLimit` is a nullable required field in responses and optional in requests (additive). The verify call gains an optional body and declares 422. The breaking-change check passed.
- **UI.** The quantity field appears only for a rated type, with the excess as a polite note before sending. A dialog asks for the reason for an excess at both approvals. The table and the record show the excess.
- **Findings.** I first named the field `rate`, but the contract's billing rule refuses it, so it became `businessLimit`/`perUnit`. Fixed before commit.

## Z-26b: sending a claim back (IMP-261), self-review 2026-12-20

Codex unavailable until 2027-01-11; self-review of the diff.

- **Security and tenancy.** The transition approved to sent_back is in the definer write trigger, under the same rule as verify and reject: salaries managed in every branch, never one's own (55000). Row security hides the update from others. The note is fixed after it is set. Claiming again is checked in the handler (422/409) and in the trigger: the claimant's own claim, sent back, in the same tenant. A unique constraint allows it once.
- **Correctness.** The limit check leaves out sent-back claims. A sent-back claim is final: it cannot be withdrawn or verified. Its Down section restores 00049's write function, because 00142's version names the columns the Down drops; sent-back rows become rejections.
- **Contract.** `sent_back` is a new ClaimStatus value, and `sentBack` and `replaces` are nullable fields that every claim response requires. The breaking-change check (run with the gates) decides whether the enum value needs owner approval.
- **UI.** "Send back" asks for "What to change". The employee's record shows the note and "Claim again", and the form says which claim it replaces.
- **Findings.** None open.

## Z-26c: a bill threshold per claim type (IMP-262), self-review 2026-12-20

Codex unavailable until 2027-01-11; self-review of the diff.

- **Security.** The column follows the claim types' grants and policies (the settings holder only; db 165 refuses the employee with 42501). The definer guard reads the type in the claim's own tenant.
- **Correctness.** The type's threshold or the company's (coalesce) in SQL, and ThresholdFor in Go: the same rule. The comparison is strictly above, as before. Its Down restores 00079's guard before dropping the column.
- **Contract.** `billThreshold` is optional in requests and nullable-required in responses (additive). The contract checks passed.
- **Findings.** None open.

## Z-53: committed idempotency keys and app.enqueue_job (IMP-264), self-review 2026-12-21

Codex unavailable until 2027-01-11; self-review of the diff.

- **Security.**
  - `app.enqueue_job` is a definer function with a fixed search_path, granted to acube_app only. It checks the kind, the attempts and the shapes of the arguments and metadata, and it forces the queue, priority and state.
  - acube_app's direct INSERT on `river.river_job` and its sequence are revoked (db 39 and 166).
  - `idempotency_mark_committed` is an invoker function under the keys' row-level security: it reaches only the bound person's own key.
- **Correctness.**
  - The mark runs inside the same transaction as the handler's writes, before the commit, so the mark and the work commit together or not at all. Read transactions are untouched.
  - The middleware's own begin, store and release transactions carry no mark.
  - Several write transactions in one request mark the same key again (the update is idempotent: coalesce).
- **Compatibility.** A duplicate unique job still reports Duplicate. Job IDs now come from the function's RETURNING instead of nextval.
- **Findings.** Only the timing test noted in IMP-264 (pre-existing, load-sensitive).

## Z-42: retention terms confirm-and-lock and the reminder (IMP-265), self-review 2026-12-21

Codex unavailable until 2027-01-11; self-review of the diff.

- **Security.**
  - The new tables carry no grants and are reached only through definer functions with a fixed search_path.
  - Writes check `app.current_user_has_permission` against the lock in the database: db 167 refuses the employee and the settings holder after the lock.
  - Confirmation names the SHA-256 of what was read, so terms changed meanwhile are refused.
  - The API checks all-branch scope again and returns 403 `retention_terms_locked`.
- **Correctness.**
  - The fingerprint covers every category's merged texts and the erasure document list.
  - The confirmation in force is the latest one whose fingerprint equals the current terms'.
  - The adviser's change adds a confirmation of the new fingerprint, in the same transaction.
  - The purge and erasure functions differ from 00089's only in reading the company's document list (the migration replaces them by text substitution, checked).
- **Accessibility.** The checkboxes sit in a fieldset with a legend. The edit button names its category. The dialog uses the kit's FormDialog.
- **Finding fixed during the work.** The edit dialog's submit bubbled through React's portal to the periods form around it; it is stopped at the dialog.
- **Open.** Z-42b (picker search).

## Z-45: notification email for every type (IMP-266), self-review 2026-12-21

Codex unavailable until 2027-01-11; self-review of the diff.

- **The helper.**
  - `queue_notification_email` reproduces notify_in's rules line for line: the same suppression order, mandatory types bypassing the switches, and the same subject sanitising.
  - It never sends twice for one notification: it checks for an existing email delivery.
  - It has no grant, and its search_path is fixed.
- **The jobs.**
  - The timesheet job queues email in a separate statement, because a data-modifying CTE's rows are not visible to a function called in the same statement.
  - The approval job's notice id is reset on each pass, so a conflict (ON CONFLICT DO NOTHING) leaves it NULL and sends no email.
- **A generator bug, found and fixed.** It first copied `timesheet_remind` from 00095's Down section (the older 00075 body). Test 99 caught it, and the generator now reads only Up sections.
- **Privacy.** The new titles carry no amounts or identities; test 84's title rule still passes.
- **Process note.** Go files were edited while the full Go suite ran. That run was stopped and is rerun on the new template.

## Z-45b: scheduled announcement notices (IMP-267), self-review 2026-12-21

- **Concurrency.** The job locks the due posts with FOR UPDATE SKIP LOCKED and records each post in the same transaction, so two workers never tell one post twice.
- **Scope.** A post archived or published by hand is no longer `scheduled`, so the job skips it.
- **Schema.** The new table first failed db test 01 (tenant tables need row-level security). Fixed with `app.apply_tenant_policy`.
- **Tenancy.** Only active companies are walked, and the audience is computed for the post's own company.

## Z-57: web security headers (IMP-269), self-review 2026-12-21

- **The nonce.** 18 random bytes from the Web Crypto API, fresh for each page request. The browser test checks it changes between requests and that every script carries it.
- **The storage origin.** It must be a bare https origin before it joins the policy, so a bad setting cannot inject a directive (unit test).
- **What the browser test found.** Radix's scroll-lock `<style>` was blocked. It is fixed through `__webpack_nonce__`, which react-style-singleton reads.
- **Scope.** The API routes keep their own stricter policy from the Go middleware, and the proxy leaves them untouched (unit test).
- **Cost.** Every page now renders per request. The app's pages already read the session, so this mostly affects the signed-out pages.
- **Lint.** The earlier Z-55a change to `next.config.js` broke lint (an undeclared env var and the `process` global). Both are fixed here, and lint passes again.

## Z-42b: former-employee search (IMP-270), self-review 2026-12-21

- **Checks.** The database function holds the permission and tenancy checks. The handler checks the length and plain text first, then the database checks again (22023). Wildcards are escaped, with ESCAPE '\\'. The result is capped at 50.
- **No new personal data.** The search returns the same fields as the list, and is not audited, like the list.
- **TDD note.** The db test and the web test were run red first. The Go test was written before the handler, but its red run was skipped, because the full Go suite was running and the package could not be rebuilt. It passes now.

## Z-55b: AWS adapters (IMP-271), self-review 2026-12-21

- **SigV4.** It is checked against AWS's published example signatures, a presigned URL and an Authorization header, and every request in the fake S3 is verified. The canonical URI escapes each key segment.
- **Presigned PUT.** It signs content-length and x-amz-checksum-sha256, so S3 refuses another body. The bucket's CORS rule (infra/aws/storage.tf) allows only the app's origin and those headers.
- **Failing closed.** ClamAV returns ErrUnavailable on any unexpected reply, a timeout or a size limit, and the upload stays held. The API refuses to start in production without a scanner, and without AWS credentials when S3 is chosen.
- **Secrets.** The inline mailer key is a Secret and never prints (test). The credential cache refreshes 5 minutes before expiry, and the endpoint is the fixed ECS link-local address.
- **Email.** The ses and resend choices were silent no-ops in production, and are now refused at start-up.

## Z-27a: settlement due dates and warning (IMP-272), self-review 2026-12-21

- **Unchanged dates.** The default family values equal the old coded values, so existing settlements and tests keep their dates. TestSettlementRun still expects 24 November.
- **The job is idempotent.** One row per run and stage, under FOR UPDATE SKIP LOCKED. A disbursed run is never warned about. The leaver is never a recipient.
- **Calendar.** The job uses the company calendar (approval_working_days: weekly offs and the company-wide holidays), the same calendar the compute uses for working days. Branch holiday calendars are not counted in either, as before.
- **The generator fix.** The seed generator had a hard-coded target file and wrote into 00140, an applied migration. That was reverted, and it now targets 00149, the latest re-seeding migration.
- **The catalogue comment.** A test-10 comment for 00148 that went missing in the Z-42b commit is restored here.

## Z-27b: earned leave on the LWD balance (IMP-273), self-review 2026-12-21

- **The leave module is untouched.** Only the settlement uses the new accrual, so employees' balances and the year-end close are unchanged.
- **Rounding.** The accrual returns tenths, as the leave columns hold. The monthly path returned unrounded numerics before; the settlement parser takes them either way.
- **Unknown carry-forward.** When the year before is not closed, the balance counts no carried days, and the line says so. Payroll can enter the days instead. It is not refused, because a late year-end close is common in January.
- **Append-only closings.** The test covers the unclosed case with a later year rather than deleting a closing.
- **Checkpoint cp3** (the full db suite) found three stale lists from 00145, 00147 and 00149: tests 14, 39 and 146. They were fixed in their own commit, with comments.

## Z-27e: letterhead (IMP-274), self-review 2026-12-21

- **Image safety.**
  - Decompression bombs: the PNG size is checked from the header before decoding (3,000 pixels a side at most, so a bitmap of 27 MB or less). The stored file is limited to 1 MB.
  - Files: only scanned, ready files of the caller's own upload are accepted, checked by the API and the trigger alike. The storage key never leaves the server.
- **Who sees the signature.** The download link is limited to the uploader and the settings readers. Any bound user's letter request gets the key server-side, but only the exit module's own permissions decide who gets a letter.
- **Versions.** The key function also accepts images from recorded versions, so a statement keeps the logo its approval saw after the logo is replaced.
- **Failure mode.** A missing image never blocks a letter; it is logged.
- **Contract.** Two flow-style YAML descriptions with commas broke the lint; quoted. The exit settings examples carry the new fields.
- **RED.** The Go tests were written before the code: they failed to compile without it. The db test was red on the missing columns (42703); the web tests were red on the missing component and section.

## Z-27d: ESI exit rows and the portal checklist (IMP-275), self-review 2026-12-21

- **Rows.** No duplicate IP rows: an exit row is only for a leaver without a line in the run. Off-cycle and settlement runs add none, so a month with several runs reports the exit once, in the regular run.
- **Access.** The definer function applies the export permission and the company check itself. It returns ids and dates only, no pay.
- **Known edge.** A leaver paid in a later month (for example, arrears) has their own row, and the exit row is not added. Payroll gets the existing zero-contribution warning only if that row is zero.
- **Wording.** Every step names its source tier; the UI says to check each on the portal. EPFO's superannuation age of 58 is the EPS age; this is the only place it is used.
- **RED.** The Go unit test failed to compile; the integration test failed on November's missing row; the db test failed on the missing function; the web tests failed on the missing function and section.

## Z-27c: the settlement's statutory heads (IMP-276), self-review 2026-12-21

- **Defaults.** No head is paid without the rule in force on the LWD. Retrenchment needs payroll's record, Telangana needs the TS setting, and the bonus needs coverage and wages within the limit. Existing settlements change only for a covered low-wage leaver (bonus) or a Telangana company.
- **Simplifications, recorded.** Average pay is the salary in force, not three months' wages. The bonus is at the minimum rate on the floor (no minimum wage on file). The accounting year runs April to March. Contract labour is not counted. Telangana's notice forfeiture is not applied. KL-111 and section 13 say so.
- **Set-off.** Only Telangana's compensation joins the pool (research 8.3). Retrenchment compensation and the bonus never do.
- **Access.** The persons count is for all-branch run managers and returns only a number; a branch-limited caller gets 0.
- **Compute rule.** The new entries count as inputs, so any entry given replaces all of them, as before; the test was corrected to that rule.
- **RED.** The family and engine tests failed to compile; the db test failed on the missing family; the web tests failed on the missing select and spec.

## Z-27f: former-employee access (IMP-277), self-review 2026-12-21

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Critical catch: the snapshot.** The former flag was first a STABLE function. It read the statement's starting snapshot, so it never saw the binding row from `bind_session` in the same SELECT and was always false. A leaver would have had their old permissions. Found by the integration test; now VOLATILE, with a comment.
- **Critical catch: operation names.** The strict middleware passes Go-cased names ("GetSession"). The allowlist used contract operationIds, so the first version refused every call. The gate now lower-cases the first letter, and a unit test checks that every allowlisted name is in the contract.
- **Deny by default.** The gate is an allowlist, not a denylist, so new operations are closed to a former session until added. It runs before idempotency replay, so a stored response can't leak. Any role grants the user still holds are inert: the session carries no permission, and every non-listed operation is refused.
- **Account takeover.** The grant resets every credential: password, recovery codes, TOTP, external identities, reset tokens and recovered access. It also bumps the epoch, so old sessions and links die. Only the invitation to the new email signs in.
- **Isolation.** The definer functions check exits.manage covering the employee, refuse the caller's own exit and run in the caller's tenant. An email held by another account, in any tenant, is refused, since a user belongs to one company.
- **Personal data.** The personal email is seen only by exit managers, in the exit's view. It is not on the list.
- **Gaps, recorded.** Form 16 is a TRACES document and is not produced. The on-screen statement is Z-27g.
- **Server/client boundary.** The browser test caught `/former` calling a helper from a client module; moved to the shared logic module.
- **RED.** db test 174 failed on the missing function (42883); the Go tests failed to compile; the web tests failed on the missing section, page, menu item and settings field.

## Z-27g1: settlement lines explained, the employee's statement (IMP-278), self-review 2026-12-21

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Access.**
  - The employee's read goes through `ownExit`, so it covers the caller's own latest exit only.
  - It answers only once approved, on the PDF's terms, and is audited.
  - The former-employee allowlist gains the single read, and the contract-match test checks it.
- **Information shown.** The employee sees what the PDF statement already gives them. HR's internal notes are lines of the statement itself, as in the PDF. Nothing new is exposed.
- **Wording risk.** The descriptions avoid rates and conditions, which come from settings and rule versions. They say what a head is, not that it is owed, so they cannot drift from the computed rules.
- **Caught by the tests.**
  - The employee's row access hides an unapproved run, so the read gave 404 instead of 409; now from the exit's status.
  - The contract's breaking-change check failed on Z-27e's FilePurpose value, which had not been listed; listed on precedent.
  - db test 14's reserved names missed 00154's two audit actions (Z-27f); added with a comment.
- **RED.** The allowlist test failed before the operation was added. The integration test was written before the handler and failed to compile without it, then failed on the 404. The web tests failed on the missing module and section.

## Z-27g2: year-end OSH encashment paid (IMP-279), self-review 2026-12-21

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Double payment.**
  - A closing line is paid by at most one approved run. A row is written only by computing, and is checked against its closing line (all the days, the line's employee, a month after the closed year).
  - Approval takes the company's arrears lock and refuses a line another approved run paid. The API answers 409 before the database's trigger would. The integration test proves it with two runs computed before either is approved.
- **A leaver.** A leaver is not in the monthly run once their settlement covers the month, so their unpaid lines go to the settlement, which stores them the same way. A monthly run approved after the settlement is refused on the same lock.
- **Access.** The due list is a definer function for all-branch run managers in the bound company. The closing lines' own policy stays as it was.
- **Pricing.** The same function as the leaving balance's encashment, so both follow the leave policy's rate setting. A person without a salary in force is skipped and paid by a later run.
- **Treatment risks, recorded.** PT on the salary alone and ESI excluded are the sourced readings (research section 3 for PF and ESI; PT by analogy with claims). The adviser is to confirm; it is in IMP-279 and KL-122.
- **Caught.** Web sentences were missing for Z-23b's leave_adjusted; added with the new code.
- **RED.** The engine and settlement tests failed to compile; db test 175 failed on the missing table; the integration tests failed on the missing line; the web tests failed on the missing sentences.

## Z-26d: bill removal from a submitted claim (IMP-280), self-review 2026-12-21

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Authorization.**
  - Only the claimant's own claim: the API looks it up by the caller's employee and answers 404 otherwise.
  - The database's row rule and trigger refuse anyone else, even through acube_app directly: db test 176 covers payroll, the approver and another company.
  - Only `removed_at` is granted for update; `removed_by` is set by the trigger.
- **Races.** The claim row is locked `FOR NO KEY UPDATE`, as a decision locks it, and the trigger reads its status under the same lock. A decision and a removal cannot interleave: whichever comes second sees the other.
- **Integrity.**
  - Nothing is deleted (an owner DELETE is still refused with P0001, which test 102 checks).
  - A removal is final; the claim keeps one bill. A removed file cannot be attached to another claim (UNIQUE file_id), as before.
- **What still reads removed bills.** File download rights (they keep the record readable to those who could read it); the claim's bills list leaves them out.
- **RED.** db test 176 failed on the missing column; the integration test got 404s for the missing route; the 2 vitest tests failed on the missing control.

## Z-26e: billable-expenses report (IMP-281), self-review 2026-12-21

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Access.**
  - The definer function returns rows only to a bound user with all-branch projects.billing.view. The API also refuses a branch-only holder with 403, so an empty report never stands in for a refusal.
  - The people CTE limits rows to the employees the viewer's reports.view covers.
  - Tenant: the function filters on the bound company.
  - db test 177 covers a branch-only billing viewer, payroll, the claimant, another company and the owner.
- **Exposure.** Rows are aggregates per client and project: amounts, number of claims and of people. No employee, purpose or bill is shown.
- **Money.** Sums are numeric, formatted as numeric(14,2) strings; the web adds them in paise (BigInt). No floating point.
- **Process.** The Go integration test was written after the handler and never seen red; IMP-281 records this, and the red-first evidence is db test 177 and the vitest test.

## Z-26f: a leaver's open claims before settlement approval (IMP-282), self-review 2026-12-21

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Enforcement where the approver cannot see.** The run approver may not read claims under row security, so the database check is a definer trigger. The API's pre-check calls a definer count. Neither can be skipped by a reader with narrower rights.
- **What the count discloses.** A number per person, given only to the person and to all-branch payroll people; null to anyone else. No claim detail is exposed.
- **Interleaving.** The leaver cannot sign in after the last working day (former access is read-only), so no new claim arrives while payroll settles. A decision made between compute and approve is seen by the approval check. A verification after compute is paid only after compute runs again; the approval's inputs_changed check (the claims fingerprint) asks for that.
- **Wording.** One claim is worded in the singular; the count's subject is the leaver's name.

## Z-26g: journey blocks and unused-benefit payouts (IMP-283), self-review 2026-12-21

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Off by default.** No migration sets a block or a payout, and the suggested types carry neither, so nothing changes until a settings holder sets them (db test 179 checks the defaults and who may set them).
- **Edits that keep values.** The update contract removes a block that is left out. The web form therefore sends the current block and payout back unless changed (vitest "keeps a block and the payout on an unrelated edit").
- **Paid once.** A tenant has one monthly run a period, and the payout is computed only in March's. A recompute replaces it. No other run pays it, so no "paid" ledger is needed (unlike claims and leave encashment, which any later run could pay).
- **Rounding.** The share is rounded half up to the paisa, and is never below nil.
- **Residual.** A person who joins in March after the run is computed gets nothing until it is computed again, like any other line.

## Z-56 part (IMP-284), self-review 2026-12-21

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **The scan's reach.** It walks the API module, skipping dot folders. Its regex matches the statements on one line, case-insensitively; comment lines are skipped. A role switch split across lines inside a string literal would slip through. That is accepted: Go SQL in this code base keeps each such statement on one line, and the test documents the rule.
- **The pin's effect.** PGHOSTADDR changes only where psql connects, not which server answers. The guard's server checks (loopback address, data directory, version) now run over the pinned connection. The template rebuild and the guard self-test passed after the change.
- **What was reverted.** Goose on 127.0.0.1 failed authentication: the developer's `.pgpass` names localhost only. Goose and CI were restored to the name, and the template was rebuilt (version 159).

## Z-28a1: PAN and GSTIN check rules (IMP-285), self-review 2026-12-21

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **One algorithm, two places.** Go and TypeScript implement the same loop, and both are tested on the same known-valid and one-off values. Python computed the corrected samples, and it agrees with the published valid number.
- **No database check, by choice.** A CHECK constraint would make a company's existing row, entered under the shape-only rule, refuse every later update with a database error. The API's 422 names the field instead.
- **The cross check's slice.** It runs only after both values passed their patterns, so the GSTIN has 15 characters and `[2:12]` is safe.
- **Process slip, caught.** While proving the cross check red, `git checkout` reset the uncommitted legal.go. It was restored from the copy taken just before, and the test rerun green.

## Z-28a2: registration number formats as a rule family (IMP-286), self-review 2026-12-21

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Two pattern engines.** Go checks with RE2 and the web with JavaScript. The patterns allowed (anchored character classes and counts) behave the same in both; a construct only one engine accepts is refused by the Go check when the version is saved, so the web never meets it.
- **The default fill.** `formatsInForce` fills a missing key from the field's own pattern. `formatOf` first took the struct by value, so the fill wrote into a copy; caught on reading and changed to a pointer before any test ran.
- **The envelope widens the database's check.** The API is now the only shape check for these five numbers. Every write goes through `org.UpdateLegalDetails`, which always reads the formats in force, so nothing reaches the columns unchecked except a direct database write, which the envelope still bounds.
- **A read before the write.** The formats are read in their own transaction before the update's. A version added between the two applies to the next save; the window is harmless.

## Z-28b: registrations per branch (IMP-287), self-review 2026-12-21

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **One column, not a table.** Putting the numbers in the legal details' row reuses the versioning, lock, audit and run snapshot (app.policy_setting_snapshot takes the whole row). A separate table would have needed its own snapshot for issued payslips.
- **Tenant isolation.** Every query names `app.current_tenant_id()` besides row-level security. Another company's branch id is refused (tested with tenant B's branch). The PT register's branch is looked up in the company's branches before anything is filtered.
- **Which branch.** The payslip and PT register both use the position in force at the month's end, so one person is never on two branches' registers for a month.
- **A change is a real change.** The stored map and the sent map are both marshalled through the same Go type before comparing, so key order and null spelling cannot make a version out of nothing.
- **Test assumption corrected.** The first org test expected "pt 1" to be refused, but registrations drop spaces like the company's. The test now uses "PT#1"; it had never passed, so no test was weakened.

## Z-28c1: one ECR per wage month (IMP-288), self-review 2026-12-21

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Loss of pay is not summed.** Two runs of one month see the same loss-of-pay days (an off-cycle run takes none), so the merge keeps the largest; summing would double the NCP days.
- **No double ceiling.** Since IMP-193 the engine charges PF across a month's approved runs within one ceiling, so the summed EPS and EDLI wages never pass it. The run lines already carry the capped figures.
- **Settings drift.** Each run keeps the settings of its own approval. The month's file takes the latest approved run's NCP rounding and legal details, as the latest statement of the company's choices; that is written in the contract.
- **Warnings with no employee.** `run_not_approved` has an empty employee code, so the web list's key now includes the index, which avoids duplicate React keys.

## Z-28c2: EPFO arrear return (IMP-289), self-review 2026-12-21

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **The split is a difference, not a recomputation.** `chargePF` runs a second time without the arrears' wage parts, against the same month's charged wages (`PFWagesCharged`), so the ceiling and earlier runs are honoured the same way.
  - Each part is the difference, floored at zero.
  - The employer's EPF and the EPS are differences too, so their sum equals the employee's share, as the test checks.
  - The Z-21c higher-wages option runs in both passes.
- **The month return with arrears apart.** It subtracts the split from the line's PF figures. NCP days and gross are unchanged; EPFO's month line carries gross as paid.
- **The arrear return without a split.** A setting of `separate` with lines computed before 00162 gives an empty file, not an error. This is recorded in IMP-289.
- **Order of fields.** The arrear file puts the employer's share before the pension contribution, unlike the month's line (EPS, then ER). This follows EPFO's list as read (P), and the test pins it.

## Z-28d: ESI reason codes (IMP-290), self-review 2026-12-21

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **00163** replaces the function with the same signature. Its grants stay (CREATE OR REPLACE keeps them). The Down restores the 00152 body. The catalogue test passed without a change.
- **Choosable codes** are checked twice, by the contract's enum and in the handler, so a code never reaches the file unchecked.
- **The members slice** is a clone (`esiMembers`), so setting `ZeroReason` never changes the run's loaded members for another output.
- **Retrenchment** is read from any settlement of the case. A settlement withdrawn and recreated keeps its row, which matches Z-27c's reading.

## Z-28e: the filing tracker (IMP-291), self-review 2026-12-21

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Bugs found by the integration test and fixed.** The PT quarter's merge used `continue`, which skipped that month's LWF filing. It also kept pointers into a slice that later appends reallocate, which lost the quarter's sum. It now keeps indexes.
- **Audit.** `audit_events.entity_id` is a uuid. The audit names the record's id, with the kind and period in the details.
- **Tenancy.** The record queries rely on the tenant policy (no explicit filter). The integration test plants tenant B's record for the same filing and sees it absent from tenant A. The upsert's conflict key includes tenant_id.
- **Today** is the company's timezone date, read in the transaction, for the "on or before today" check.
- **Known simplifications**, recorded in IMP-291:
  - PT and LWF are read from the current company settings, not each run's.
  - A month whose PT is above the threshold stays monthly even when the quarter's other months are quarterly.

## Z-28f: the LWF register (IMP-292), self-review 2026-12-21

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **The member loader's error slots** moved to keep one slot per value: amounts 0 to 12, paid 13, lop 14, government EPS 15. `errs[9]` (EPS wages) still guards the government EPS fallback.
- **A state the filing_due rule does not know** gives "Not set", never an invented date. A company with versions that start after the run's month (ErrNoRule) gets the same.
- **The LWF state and registration** are the company's current ones, like the PT register's code. A branch's own LWF registration (Z-28b) is not used in this register; the PT register alone takes a branch. Recorded as a known simplification.
- **cp8 finding fixed in the same unit:** claim-type-threshold.test.tsx's POST mock returned `{}`, and the success message then read `value` from it after the test ended (an unhandled rejection that made the full vitest exit 1 with every test passing). The mock now returns the claim's value and approver.

## Z-29a: the maternity medical bonus (IMP-293), self-review 2026-12-21

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Tenant isolation.** The definer function filters on `app.current_tenant_id()` and the caller's all-branch payroll scope, and takes only the run's people. The duplicate check reads the caller's own run lines under row security.
- **Once a birth.** The check skips the run being computed, so a recompute keeps the bonus; an earlier month's live run blocks it so two open runs cannot both pay it. A deleted run's lines go with it, so the bonus becomes payable again, as intended.
- **Two leave requests for one birth** (a cancelled one and a new one with the same date) give one code; DISTINCT keeps one row.
- **Known simplification:** a birth with no expected delivery date takes the leave's start date for its code, so two such leaves for one birth with different starts would pay twice. Maternity leave for a birth asks for the expected date (migration 00072), so this is an edge case; recorded.
- **Removed UI field.** CYCLE_FIELDS still maps a 422 on maternityMedicalBonus; the field is unchanged in the body, so the server never refuses it now.

## Z-29b: the maternity benefits notice (IMP-294), self-review 2026-12-21

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Access.** The endpoint is the caller's own kind (x-acube-authorization own) but reads only company values, no personal data; leave_policy_settings has the tenant row policy, so another company's values cannot be read (tested). The access suite passed.
- **Copy.** The statutory statements carry no figure beyond the Code's (15 months, 50 employees, four visits); the four visits are tagged S in IMP-294. The screen says the values are provisional.
- **The checklist item for every joiner** is a deliberate simplification (no gender at joining).
- **Other leave tests** render My leave with a fake API that answers 500 for the new route; the section shows its retry state and no test depends on it. No unhandled rejection in the leave tests.

## Z-30a1: leave notice and certificate rules (IMP-295), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **As made.** The flags are computed in the INSERT from the type's row in the same transaction, and the application has no UPDATE on them, so a later rule change cannot rewrite history.
- **Defaults on create** depend on the code (EL, PL) and the leave policy's sick code, as D-20 names the leave by kind of use, not by a stored kind; recorded as provisional.
- **Omitted and null** are told apart for documentAfterDays with httpx.BodyHas on create and update, as the type's other nullable fields are.
- **Not refused:** no new 409 or 422 for short notice or length; only noticeDays above 90 is a 422.
- **cp9 finding fixed separately (7b914126):** db test 16's audit allowlist lacked Z-28e's and Z-28f's names.

## Z-30a2: leave request certificates (IMP-296), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Found in review and fixed before commit:** the append-only link table first blocked the leave retention purge, through the foreign key to leave_requests, and would have left a purged request's certificate behind. Now:
  - The foreign key cascades.
  - Deletion is allowed only under the purge mark (reject_delete_unless_purging).
  - An AFTER DELETE trigger deletes the file and queues its stored object.
  - The integration test proves both.
- **The file read rule** is SECURITY DEFINER, so it cannot lean on the request's row security. The leave read policy of 00102 is written out in the new branch; the integration test checks the employee, the approver and HR (allowed) and a colleague and another company (refused).
- **Checked twice:** the API checks the file, status and limit for clear errors, and the database guard checks the same.
- **Not done here:** HR's leave list and Team leave do not yet show the documents (the approver does). Recorded as part of KL-91's note.

## Z-30b: compensatory off (IMP-297), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Placement:**
  - The endpoints and the approval hook are in attendance, because the attendance package imports leave.
  - An init-time hook into leave was considered and rejected; the repository has no precedent for one.
  - The leave package reads comp_off_requests only by SQL, for the credit arithmetic.
- **Found in review and fixed before commit:**
  - An HR adjustment on the comp-off type would have been ignored silently by the credit balance. It is refused now (409 comp_off_credit, tested).
  - The approver could not see the policy thresholds. creditIfApproved is computed server-side.
  - The duplicate-ask test reused an Idempotency-Key and got a replay. The test now uses a fresh key, which is the server behaving correctly.
- **Read with the decider's access:** worked time is read with the decider's access (monthDays under row security). An approver who cannot read the employee's punches, such as a delegate outside the reporting line, would see 0 and be refused. This is recorded in KL-91's note as a limit to review at the owner's acceptance.
- **Expiry is computed, not swept:** an expired credit stops counting at read time, and nothing is deleted.

## Z-30c: leave recount on a weekly-off or holiday change (IMP-298), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Design choice:** an API-side recount was drafted first. It would have needed `days` granted to acube_app and the update policy widened for leave and calendar managers. Under row security, a calendar manager could not see the requests, so the recount would have been silently incomplete. It was replaced by the database function before any code was written. The reason is recorded in IMP-298.
- **Found by the project's own checks and fixed:** the first function inserted into audit_events directly. 16_audit_events forbids that outside app.write_audit. It now uses write_audit, and the name is database-only.
- **Two counting paths:** the SQL count duplicates countDays. TestLeaveRecount pins the two together through the day-count endpoint, for half days and weekly offs, and the holiday stage is red by probe. A future change to countDays must change app.leave_halves too; a comment in the migration says so.
- **Locks and cost:** the recount locks the company's candidate rows (FOR NO KEY UPDATE) in id order, inside the HR change's transaction. For a large company, a weekly-off change touches every open request; this is acceptable at the expected sizes and is noted in the KL entry.

## Z-30d: advance accrual and joiner proration (IMP-299), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Placement:** proration is in the one SQL entitlement function rather than in Go, because the year's close and encashment read the function directly, and a Go-only proration would have disagreed with them.
- **Advance accrual's limit:** the check compares the entitlement at the start with the whole year's taken and pending days. A request in March therefore also counts later requests, which is conservative and as before. The 409 names the date the days will be available by.
- **Versioning:** the proration setting is current-state, not versioned, so turning it off changes earlier years' allowances on screen. Closed years are kept by their closing lines. This is recorded in KL-125's note.

## Z-31a: HR second step (IMP-300), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Why a function adds the step:** step 2 is added by a definer function, not the API. approval_steps' insert policy lets only the requester insert, and the second approver must be chosen among users acube_app cannot list. The function acts only right after the caller approved step 1, with nothing else open and no step 2 yet, so it cannot be used to add steps at will.
- **Found while testing and fixed:** the reminders run counted every step from the submission, so a second step added after a slow first step was overdue at once. It now counts from the previous decision; the probe confirms it.
- **Remaining:** the inbox shows the steps and their deciders. My leave still shows "Pending" until the last step, with no "waiting for HR" stage; this is recorded in KL-92's note.

## Z-31b: bulk decisions (IMP-301), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Design:** the bulk decision runs each item through the same `decide` as the single decision, so authorization (approver, escalation, delegation), the subject lock order, the second step (Z-31a), settling and notices cannot drift between the two paths.
- **Transactions:** one per item, so items succeed or fail independently. The server, not the page, enforces which items may go in bulk.
- **Known limit:** an unexpected (non-problem) error on one item answers 500 after earlier items were committed. The page reloads the inbox, so what remains is visible; recorded in IMP-301.
- **Contract:** the audit annotation must be bare names. "approval.step_decided (one per decided item)" failed check-audit-actions and was fixed.

## Z-31c: approvals rest (IMP-302), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Found while building:** approval_step_overdue counted every step from the submission, so after Z-31a a second step would have shown Overdue at once. Fixed in 00173 with the reminders run's base, and covered with the branch holiday change.
- **Ending a delegation early** reuses cancelled_at, keeping the table's one-change rule. The status says ended or cancelled by whether cancelledAt falls on or after the start (company date).
- **delegateCanDecide** uses app.approval_delegates(), which leaves out the caller. The caller, on an approvals.decide operation, counts as deciding.
- **secondStep** is read under row security. HR's lists show false for requests whose steps HR cannot see; the inbox shows the steps to HR when it is HR's turn.

## Z-32a: early leave and the missed check-out (IMP-303), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Regenerated names:** DayMark and AttendanceFlagKind now share a value (missed_check_out), so oapi-codegen prefixed every constant of both enums (api.Late became api.DayMarkLate, api.Absent became api.AttendanceFlagKindAbsent). The rename is mechanical; the build and vet pass.
- **The flag's day count** reads one extra calendar (from the first missed day to today) only when a month has a missed check-out, so a normal month costs nothing more.
- **A day with a missed check-out is never a half-day flag:** its worked minutes only count up to the last check-out, so it would otherwise look like a half day before the employee could correct it.
- **Early leave** is not marked on a flexi shift (judged by its hours), on a leave or work-from-home day, or on a holiday, so a half-day leave in the afternoon gives no mark.
- **Payroll:** `payroll_unpaid_leave` counts any kind but half_day as a full day, so a confirmed missed check-out is one day of loss of pay, named "Missed check-out (confirmed by HR)".

## Z-32b: corrections across midnight and closed months (IMP-304), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Found while building:** the insert grant on attendance_corrections lists columns, so the new column needed its own grant (the first run was 403). db test 194 checks it.
- **The closed check** runs inside the request's lock on the employee, and again in Settle before an approval, so a payroll approved between request and decision is caught. A rejection is never refused, so a stale request can always be cleared.
- **Bulk approval** goes through the same Settle, so a closed-month correction is reported as refused (period_closed) in the bulk results, not as an error.

## Z-32c: team attendance view (IMP-305), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Cost:** one month computation per report, as the employee page does for one person. A manager with very many direct reports (up to 500) makes the request slower. That is accepted: direct reports are few in practice.
- **Scope:** only `app.bound_user_reports()`. An HR holder without direct reports gets an empty list, never the company. Tested for HR, an employee and a former manager.
- **Withdrawn data:** the over-daily-limit mark is left out (withLimit false), as the employee's own view leaves it out.

## Z-32d: attendance export (IMP-306), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Two checks:** the Go handler needs attendance.export and a read code, and `app.record_export` checks attendance.export again. A probe that weakened the Go check still failed, with 404 from the database.
- **Size:** the whole month is built in memory before the row limit is checked. Up to `export_max_rows` (100,000) rows, about 3,300 people, the CSV is a few megabytes, which is acceptable for one request. A larger company is refused with too_many_rows, after the work is done.
- **Personal data:** the file has times and flags, never a reason, a decision comment or a pay figure.

## Z-32e: dismissed flag raised again and the flags review reminder (IMP-307), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Re-raising:** a flag's kind changes only through the guard. The app's UPDATE policy still requires an attendance manager covering the employee, never the employee themselves. The guard fires on `UPDATE OF kind, worked_minutes` only, so decisions are unaffected.
- **Reminder recipients:** the job counts every 'use' holder of attendance.manage, including branch-scoped ones. They see only their branch's flags on the page.
- **Reminder timing:** the job checks `extract(day) >= flag_review_day` on the company's local date. If the worker is down on the day, the reminder goes out on the next run that month. It is never sent twice in a month (primary key).
- **Probes:** turning the re-raise branch off failed TestFlagReraised. Removing the day check in the template's function failed TestFlagReviewReminder ("not before the 5th"); the template was then rebuilt from the migrations.

## Z-32f: flags undecided at approval (IMP-308), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Two layers:** the database guard is the authority. The Go check gives a clearer 409 for a decided flag. Removing a decided flag is refused by the delete policy (open flags only), and the guard refuses it too.
- **Charging:** no payroll code changed. TestLateFlagCharged shows November's run charging an October flag confirmed after October was approved: one day, "Unpaid leave charged for Oct 2026".
- **Timing:** a late decision taken after the next run is computed but before it is approved is charged one run later, as for late leave (D-16 (1)). It is never lost and never charged twice, because the adjustment compares the charge with what earlier runs charged.
- **Probe:** allowing the re-raise in an approved month failed TestFlagsAfterApproval with a 409 from the guard. Before 00178, both new API tests and db test 197 failed.

## Z-32g1: overtime counted and reported (IMP-309), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Scope and cost:** only covered people with punches or an approved correction in the weeks are read; each reads at most two months of days. A month view per person per request is the same cost as the attendance export.
- **Caps:** these come from app.employee_shift_days for every day, including days without a shift, so each day uses its state's cap.
- **Versioning:** a limit changed today never rewrites a past week (the test checks November keeps 48 hours).
- **Probe:** removing the rounding failed TestOvertimeCounted (20 minutes, want 30).

## Z-32g2: overtime eligibility and approval (IMP-310), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Tenancy and authority** are enforced twice:
  - in the API: the covered-employee checks and the direct-manager query;
  - in row-level security: inserting and updating eligibility needs attendance.manage covering the employee, not oneself; approval writes need the direct manager, not oneself, stamped as the current user.
- **The frozen month** is guarded in the API and again by the trigger. A probe that removed the API check still returned 409 period_closed from the database guard.
- **Probe:** treating every week as payable failed TestOvertimeEligibilityAndApproval.
- **Accessibility:** the browser test found a "Change" button whose accessible name didn't contain its label (WCAG 2.5.3). Its name is now "Change the approval for …".

## Z-32g3: overtime pay through payroll (IMP-311), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Arithmetic** uses big.Int: paise × minutes × percent can exceed int64 for large salaries.
- **Pricing source:** pricing uses the salary in force, not prorated: overtime is paid for hours worked, not days.
- **Without a salary:** a person without a salary gets no overtime line. The run already lists them as having no salary.
- **Probes:** removing the loader failed TestOvertimePaid (overtime 0). Removing the approval check failed it too (200 instead of 409).

## Z-32h: weekly rotating rosters (IMP-312), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Per-day shift function.** app.employee_shift_days keeps its signature, so its readers are unchanged. The roster's day is read with `weeks -> (days since start / 7 % weeks) -> (isodow - 1)`. A JSON null gives no shift.
- **Night-window check.** app.shift_crosses_window can't be executed by the runtime role, so the consent cascade filters in Go with crossesWindow, as endNightAssignments does.
- **Probes.** Removing the notice warning failed TestRosters. Removing the consent cascade failed it too.

## Z-33a: the branch geofence (IMP-313), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Privacy.** The position is used in the request only: placePunch computes the distance and the insert stores the location and the distance. The punches table has no coordinate columns, which TestGeofence and db test 202 both check.
- **Types.** Coordinates are format: double in the contract, so Go reads float64; float32 would move the office by a metre or more.
- **Probes.**
  - A refused position not counting as outside failed TestGeofence.
  - Dropping the work-from-home exemption from the mark failed it too.
- **Process slip.** The contract check regenerates the API client, and I ran it while the cp13 browser run was building: browser batches 2 and 3 failed their type check. They are rerun at the end of cp13.

## Z-33b: the biometric device base (IMP-314), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Trust boundary.** A device has no session. The push route is outside /api/v1, with the origin check and CSRF not applied, so the secret in the path is the authorization, and the serial must match it as well.
  - app.device_push is granted to acube_auth only, never to acube_app; db test 203 checks both.
  - key_hash is not selectable by acube_app, and only the function sets last_push_at.
- **Alternation and ordering.** Alternation copies the stamp trigger's rule, a day's punches alternating in, out. Records are sorted by time, and a record at or before the day's last punch is skipped, so the trigger's repeat check never aborts a whole push.
- **Rate limiting.** The push route has no rate limit; guessing a 256-bit secret is not practical, and the 1 MiB and 1000-record caps bound the work per request. Noted in KL-181.
- **Probes.**
  - Treating a switched-off company as on failed TestDevicePush.
  - Moving the offline threshold to 30 minutes failed TestDevices.
  - Removing the parser's record cap failed TestParseAttLog.

## Z-34: timesheets: withdraw, project managers' hours and query, settings permission, export (IMP-315 to IMP-317), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Authority sits in the database.**
  - Withdraw, query and the project hours are definer functions that check the bound user: the week's own employee, or the project's manager.
  - The week guard accepts submitted to draft only once the request is cancelled, so the API cannot return a week to draft any other way.
  - Project managers never approve: the query function refuses an approved week and the manager's own entry.
- **The export.** It narrows rows to the caller's timesheets.view coverage on top of row security. Row security alone would let a reporting manager export their reports' hours, which D-23 (5) does not give them; a test checks it.
- **Defects found while testing.**
  - The withdrawn notice's title had no {date} placeholder, so app.notify refused the parameter (22023). Fixed in the migration before commit.
  - The 205 test expected parentheses that Postgres does not print; the expectation was corrected, and the rule tested is the same.
- **Probes.**
  - Letting a manager query their own entry failed TestTimesheetWithdrawQuery.
  - Dropping the export's coverage clause survived at first. Row security hid the rows from the export-only user, so a reporting-manager case was added, and the probe then failed the test.
  - Accepting leave.manage for the settings failed TestTimesheetSettings.
- **Rule changes with updated tests.**
  - The navigation test, the timesheet rules test, db tests 25 and 99, and the access counts (63 to 65 codes).
  - The demo grants: the org admin's codes gain timesheets.settings.manage, and the timesheet codes gain timesheets.export, matching the system roles' defaults.

## Down guards on every migration, self-review 2026-12-22

- **The gap.** While writing Z-34 I found that migrations 00031, 00054, 00099, 00100, 00183 and 00184 lacked the local-only guard on their Down sections. Every migration from 00008 should refuse its Down outside a local test database (production is fix-forward). Two of the six are my own (Z-33a, Z-33b).
- **The check.** db/scripts/check-down-guards.sh now fails naming any migration from 00008 without the guard, and db/scripts/test.sh runs it before the migration cycle. It failed first, naming exactly the six.
- **The fix.** The six gained the guard. Only their Down sections changed, so no database's applied schema changes. Each guard refuses on the maintenance database, and the Downs of 00183 and 00184 ran on the test database (down to 182 and up).

## Checkpoint cp13 database fixes (migration 00188), self-review 2026-12-22

- **What the suite found.** The database suite had not run since Z-33a, so cp13 found that:
  - attendance_device_users (00184) lacked the unique (tenant_id, id) key that db test 01 requires of every tenant table;
  - timesheet.withdrawn (00185) was made in-app only, against the rule that every notification type can be emailed (db test 168);
  - three pins (14, 56 and 95) had not followed the deliberate changes of Z-33a, Z-33b and Z-34.
- **The fixes.** Both breaches are fixed forward in 00188, not by editing the committed migrations; the pins are updated with comments. All five tests pass again.
- **The lesson.** A unit that adds a table, a notice or a permission runs db tests 01, 14, 56/95 (where touched) and 168 among its targeted tests.

## Z-35a: holiday types, tentative dates, copy, branches per holiday (IMP-318), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Why the mark changes nothing.** A tentative holiday stays a holiday for every reader. None of the eleven SQL functions and Go readers of holidays had to change, and a reader cannot misread the mark.
- **Authority.**
  - A published calendar stays read-only under row security. The only write into one is app.settle_tentative_holiday, a definer function that checks holidays.calendar.manage, the tenant, the tentative mark, the dates and the year itself, and recounts leave in the same transaction.
  - The copy and the add to several calendars are plain inserts under the existing draft and permission policies.
- **Defects found while testing.**
  - The confirm and move audit names were first registered as application names; the database writes them. Moved to database_audit_actions (db tests 14 and 16).
  - A test helper signed in a user that only some fixtures make; the test now makes its own user without the permission.
  - A generator name collision: the new enum value company made oapi-codegen prefix the notification placeholder constants, so activity uses the prefixed names.
- **Probes.**
  - Copying a confirmed festival without marking it tentative survived at first, because every festival in the test was tentative. A confirmed festival was added, and the probe then failed the test.
  - Ignoring alsoCalendarIds failed TestHolidayTypesTentative.
  - Dropping the tentative mark from the row failed 2 UI tests.
- **Rule changes with updated tests.** Two holiday UI tests compared the exact body; the dashboard fixture's holidays gained type and tentative.

## Z-35b: optional holidays (IMP-319), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Design risk.** A flag on holidays would have needed every one of the eleven SQL readers and the Go readers to exclude optional days, and one missed reader would have given everyone the day off. The separate table removes that failure mode, and db test 208 checks that no function reads it.
- **Authority.** The writes are under the same restrictive policies as holidays: draft calendars only, by calendar managers. The date-once trigger is a definer, so it sees both tables whatever the caller may read, and it locks the calendar row first. Choosing a day goes through the leave request path, so the approver, overlap, payroll lock and cancellation rules all apply unchanged.
- **Probes.** Each of these failed TestOptionalHolidays:
  - skipping the yearly limit;
  - skipping the optional-date check;
  - removing the optional_holiday branch (the day then fell to the special-leave rules).
  
  The new UI and dashboard tests were run red first.
- **Rule changes with updated tests.** Two holiday UI tests compared the exact body.

## Z-36: project rules and income (IMP-320), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Leaks.** Income is rate data times hours. Every path to it is behind all-branch projects.billing.view:
  - the definer function checks the bound user's scope (db test 209: branch billing viewer, employee, other company, owner and platform role all read nothing);
  - the two GETs use needAll;
  - the export needs reports.export and the report's codes, including billing.
  
  The saved report path was removed because its run is under reports.view. The contract checker caught this before review.
- **Triggers.** Both triggers are definers with a pinned search_path and schema-qualified names. They lock the assignments they change and audit each change. The exit trigger deletes only assignments that start after the last working day: hours cannot exist on them, because timesheet entries must fall within an assignment.
- **Money.** Amounts are summed in SQL as numeric and rounded to 2 places only at the output. The browser sums in hundredths, so float drift cannot reach a total.
- **Probes.** TestAssignmentRules failed when the update rule or the leaver rule was skipped. Db test 209 was red before 00191. The UI tests were red first, including the missing-rate warning.
- **Rule changes with updated tests.** The directoryCan expectations.

## Z-37a: assets by branch, transfers, due-back notices (IMP-321), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Reach.** Row security narrows by branch; the API adds inReach to the inventory and a device's page, because row security also shows holders and their managers the devices they hold (a branch IT administrator holding another branch's laptop must not see it in the inventory they manage). The red probe (dropping inReach) failed TestAssetBranches as expected. Writes check the asset's branch (403) before locking, and the new branch (422 unknown, 403 out of reach).
- **Custody guard ordering.** A handover of a device out of reach is refused by the custody guard (23514: under the caller's row security the device is not in stock) before the policy (42501); either way it is refused, and the API answers 404 first. Db test 210 records this.
- **Transfer atomicity.** One transaction: lock the device, close the open handover, set in stock, open the new one through the same handOver path as a hand-over (the custody guard still demands a device in stock), notify both, audit.
- **Worker.** asset_returns_due_run is a definer granted to acube_worker only (db test 210), skips locked rows, and stamps due_notified_on so a rerun sends nothing.
- **Accepted.** A withdrawn due date (set back to none) is not offered in the UI; IT records a return or transfer instead. Accessories stay company-wide by design.

## Z-37b: software licences (IMP-322), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Seat count races.** The API checks seats and an open seat under FOR UPDATE on the licence (manageLicence), and the database repeats the count in app.guard_licence_seat under the same lock, so a concurrent give cannot exceed the seats; the partial unique index keeps one open seat per person. Db test 211 covers the third seat on a licence of two, the cut below seats in use, the release before the given date, and a second release.
- **Reach.** Licences follow the asset pattern: row security by branch for viewers and IT, plus a holder reading the licences they have a seat of. The API adds the branch reach (licenceReach) to the list and the page, so a seat holder with assets.view in another branch does not see their own licence in the IT list. Seat writes through another branch are refused by the guard (42501), as db test 211 shows.
- **Names.** The name check reads only licences in reach; a name taken in another branch is still refused by the unique index (409 name_taken), and creates and edits take a per-company advisory lock so two adds with one name answer 409, not 500.
- **Worker.** licence_expiry_run is a definer for acube_worker only, skips locked rows, stamps expiry_warned_on, and a changed expiry date clears the stamp in the licence trigger.
- **Problems found while building.** The notification title may not carry a name placeholder (its check allows only date-like ones), so the title is generic and the date carries the detail; branch IT could not read the warning days (asset_settings is all-branch only), fixed with a definer; the Down dropped licence_seats while a licences policy still referred to it, fixed by dropping the policy first.
- **Accepted.** Licence keys and costs are not stored; neither is in D-27 (6).

## Z-37c: maintenance log, refresh dates and the due report (IMP-323), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Append-only.** asset_maintenance has SELECT and INSERT grants only; db test 212 shows an UPDATE and a DELETE refused (42501). Reach follows the device's branch through app.asset_branch, as custody does.
- **Due report.** Uses the inventory's inReach so holders and managers, who may read a device under row security, see only devices their grant covers; least(warranty_end, refresh_on) ignores a null side, so a device with one date is due on that date. The red probe (dropping the retired filter) failed TestRefreshAndDueReport as expected; restored. A partial index on least(...) for non-retired devices serves the report.
- **Generated names.** The new maintenance kind enum shares "repair" with the request kind, so oapi-codegen prefixed the request kind's constants; the one use (api.NewItem) became api.AssetRequestKindNewItem.
- **Accepted.** The report has no export; the window is chosen on screen. Logging does not set the device's status.

## Z-37d: the asset import and printable labels (IMP-324), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **All or nothing.** The import checks every row before writing; when saving it holds the per-company tag lock the single add takes, so a concurrent add cannot slip a clashing tag in between the check and the insert, and every insert runs in the request's transaction: one failure rolls all back.
- **Reach.** Branch codes resolve against the company's branches with app.bound_user_covers_branch('assets.manage', id); a blank code needs the all-branch grant. app.asset_tags_taken reads only the caller's company (db test 213) and only answers which of the given tags exist.
- **Parsing.** encoding/csv with a byte order mark stripped; blank lines skipped; a row with the wrong number of values is one problem for the whole row; broken quoting stops the reading with the line it began on. Unit tests cover each problem's words and order.
- **A slip caught.** While writing the labels I first wrote a new QR test over the existing lib/qr.test.ts (Z-13); I restored the committed file from git before going on and reused the existing encoder and QrCode component instead.
- **Accepted.** The browser check covers layout only, as the mock answers reads; behaviour is covered by TestAssetImport against the real API. Nobody has yet scanned a printed label with a phone: listed for owner acceptance testing.

## Z-37e: partial accessory returns (IMP-325), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Stock arithmetic.** A full close after parts puts back quantity minus parts, not the issued quantity (db test 214 checks it: 10, issue 5 → 5, part of 2 back → 7, 1 lost → 7, closing 2 → 9). The stock list's issued count and My assets subtract the parts.
- **Races.** Part returns and the full return lock the item, then the issue, as an issue does, so two returns of the same issue queue and the second sees the first's parts.
- **Changed function.** 00196 replaces app.guard_accessory_assignment (from 00080) with the parts check added; the Down restores the 00080 body verbatim (copied by script from 00080, not retyped). Round-tripped.
- **Compatibility.** returnAccessory without a count behaves as before, so older clients and the existing tests are unchanged. The only test change is the date message, now naming the last part.

## Z-38a: policy due dates and reminders (IMP-326), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Changed functions.** 00197 replaces app.policy_version_guard and app.policy_acknowledgement_status (00084). Their Down bodies are copied by script from 00084, not retyped; the migration round-trips. The status function now reads its audience from app.policy_audience, so Z-38b changes one function.
- **Once only.** policy_reminder_runs has one row per version and kind (primary key), and the run skips a kind once it or a later kind has run. Two workers at once: the second insert fails on the key and its transaction rolls back with its notices, so nobody is told twice.
- **Reach.** app.team_policy_status is a definer filtered by app.bound_user_manages_employee and the caller's company; it returns names, codes and titles only. app.policy_reminder_run is granted to acube_worker alone (db test 215 refuses acube_app).
- **Red first.** db test 215 before 00197 (no columns); the Go test before PolicyReminders existed (compile), and a probe flipping the overdue comparison made it fail; the web test before the rules existed.
- **Accepted.** Overdue counts use the company's date at read time. A version published ahead of its effective date is asked for at once; Z-38b settles the effective date.

## Z-38b: policy audiences and effective dates (IMP-327), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **One audience function.** app.policy_audience is the single place that says who a version asks; HR's status, the reminders, the team list, the acknowledgement guard and the caller check (bound_user_in_policy_audience) all read it, so they cannot disagree. Its Down restores the 00197 body, copied by script; the migration round-trips.
- **Isolation.** The audience guard checks that every chosen id is the company's own branch, department or role, each once (db test 216 tries another company's branch and a branch passed as a department). The feed filters by the caller's audience in SQL; acknowledging a version not meant for you is refused in the database as well as the API.
- **Effective date.** app.policy_version_in_force is an invoker, so row security still applies; the API uses it only when the newest version is dated ahead.
- **Changed test.** TestPoliciesPublishAcknowledgeAndRemind expected version 2, effective 1 Jan 2027, as current; it now reads version 1 in force and version 2 upcoming, with a comment. The web fixtures gained the required audience, with comments.
- **Accepted.** Membership is read at the time, not frozen as names (IMP-327). A choice whose branch, department or role is later removed still names it; the people in it are whoever holds it then.

## Z-39a: appraisal eligibility (IMP-328), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Telling hand adds apart.** The cycle's opening and the worker insert with a stage; the application has no privilege on stage, so an insert without one is HR adding someone. The guard then requires the caller to be HR covering the employee, not themselves, with a reason, into an open cycle; RLS adds the same covering check. A first version keyed this on "a user is bound", which refused the cycle's own opening (run by HR); db test 217 caught it.
- **Changed functions.** 00199 replaces app.appraisal_guard, app.appraisal_cycle_open and app.appraisal_cycle_guard (all 00088). Their Down bodies are copied from 00088 by script; the migration round-trips.
- **Removed appraisals** are refused every change except adding back, by the database as well as the API (404 to the employee and appraiser, 409 removed to HR's sign-off and appraiser change).
- **Changed tests.** db test 112's pinned audit actions gained the two new actions; the Go settings bodies and the web settings fixture and PUT expectation gained the minimum service; each with a comment.
- **Accepted.** Probation and notice are read as of now, not as of the period. The run uses one Indian date for every company, as the other daily jobs do.

## Z-39b: appraisal reminders (IMP-329), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Privileges.** The reminder run is a definer granted to acube_worker only (acube_app gets 42501, db test 218). HR's reminders are an append-only table whose trigger stamps the day and the user and requires appraisals.manage; RLS repeats the check; the unique key gives the once-a-day rule. The API counts only the employees the caller covers and never the caller's own appraisal.
- **A defect found by the tests.** The ready-for-sign-off lookup first used app.company_today, which acube_app may not run, and turned the appraiser's rating into a 403; the old appraisal tests caught it. It now reads the tenant's time zone directly and treats a branch it cannot see as none (all-branch HR only).
- **Changed tests.** db tests 112 (pinned notice types and audit actions) and 16 (audit names, also Z-39a's two names left out before), the catalogue pin (702 to 704), the Go and web settings bodies and fixtures (reminder days), each with a comment. db test 218's counts were loosened to "someone" after the shared fixture put others in the cycle; the kinds and the once-only rule are still checked.
- **Accepted.** A reminder round that finds nobody waiting is still recorded, so it is not tried again. The run uses one Indian date for every company, as the other daily jobs do.

## Z-39c: drafts, sign-off after closing, the period's department (IMP-330), self-review 2026-12-22

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Draft privacy.** One restrictive row policy for every command limits the drafts to the bound employee; the guard (definer) sets the employee from the appraisal, refuses anyone else (42501) and any appraisal past the self-review, removed or in a closed cycle (23514). The application may only insert the appraisal and the text and update the text. db test 219 checks that the appraiser and HR read none and that nobody else can clear one.
- **Changed function.** 00201 replaces app.appraisal_guard (00199) with one change, an exception to the closed-cycle check for the hr_review to signed_off step with nothing else changing; the existing checks for that step (HR covering, never the employee or appraiser) then apply. The 00199 body is copied by script into the Down; the migration round-trips.
- **Changed tests.** db test 112's "nor its appraisals" now expects HR's sign-off after closing to pass and checks that a removal is still refused; the web close message test; the employee's closed-cycle wording; each with a comment.
- **Lean rows.** The HR cycle query passes NULL for the self-review and the comments; the shared scanner gives an empty comment in that case, and rows never carry the rating. The full readers are unchanged.
- **Accepted.** Department names come from the position covering the period's last day; a position change on that very day takes the new one (effective_from is inclusive).

## Z-40a: report definitions and speed (IMP-331), self-review 2026-12-23

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Scope unchanged.** The people query now tests the reader's cover as a set once per statement (IMP-225's functions) and short-cuts the branch test for an all-branch holder only when the person has a branch; a person with no position still goes through app.bound_user_covers_branch as before. TestHeadcount, TestMovement and the branch reporter's checks are unchanged and pass.
- **New definers.** app.report_voluntary_leavers and app.report_leave_days_inside each limit themselves to the employees the caller covers with reports.view (db test 220: a reporter for another branch gets nothing). They return ids and day counts only; exit reasons and leave details stay unreadable.
- **Monthly rows.** One grouped query over the months and the people (LEFT JOIN, so months with nobody still appear) replaces a pair of subqueries a month.
- **Changed tests.** TestModuleReports's expected leave days follow the new rule (they used start dates); the web test reading "25.00%" now reads the period's tile, as the 12 months' tile shows the same figure; each with a comment.
- **Accepted.** An exit without an exit case counts as involuntary, as D-24 (2) puts it ("other exits"). The rolling 12 months use the people placed by their position on the report's last day, as every report groups them.

## Z-40b1: utilisation, assets and help desk reports (IMP-332), self-review 2026-12-23

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Test order.** The Go test was written after the handlers, so it passed on its first run. To show it can fail, two mutations were run and both failed it: available hours without the leave deduction, and every custody counted as held on the last day. The web test and db test 221 were run red first.
- **Scope.** Every query joins people() (the reader's reports.view cover and the branch and department filters) and runs under row security, so custody and tickets also keep their own rules. The help desk report also tests app.bound_user_handles_ticket for each ticket, so a requester's own tickets in a queue they do not handle never count. app.report_leave_days limits itself to the same cover and returns only a number of days a person (db test 221: a reader of another branch gets nothing; the owner, bound to no one, nothing).
- **Data shown.** Utilisation and assets list people by name, as other people-level tables do under reports.view; the help desk report has no names. No salary or rate data is read.
- **Billable hours.** One LATERAL bool_or over the person's assignments on the work date, so an overlapping pair of assignments cannot double the hours (the dashboard's plain join could; that dashboard is unchanged).
- **Accepted.** Medians use calendar hours, not the help desk's SLA working hours; tickets raised by a user with no employee record are left out, as reports count employees.

## Z-40b2: claims and advances, and the access review (IMP-333), self-review 2026-12-23

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Test order.** The Go test was written after the handlers. Two mutations were run: dropping the all-branch rule for payroll.salary.view failed it (a branch-only reader got 200); dropping the withdrawn filter did not, as withdrawn claims never reach the amount columns. The test then gained a claim type whose only claim was withdrawn, which must show no row, and the mutation failed it. The web test and db test 222 were run red first.
- **Money data.** The claims report needs payroll.salary.view in all branches (need with allScope), and row security on claims and loans already limits them to declaration readers (all-branch salary codes), so a branch-only reader would see nothing even past the check.
- **Access review.** Reads users, user_roles, roles, role_permissions and branches under the tenant policy, and the sensitive flag through app.permission_catalogue (the app role cannot read app.permission_codes). It names accounts and emails, as the access pages do for the same codes. needFor routes the saved-report and export checks to the access codes, not the directory; the export takes only `to`, like headcount.
- **Accepted.** The page shows the claims tab to any payroll.salary.view holder; a branch-only one gets the API's 403 as an error, as billable expenses does (the page knows codes, not branch scope).

## Z-40c1: managers' team reports (IMP-334), self-review 2026-12-23

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Test order.** db test 223 and the web test were run red first. The Go test was written after the handlers. A mutation that dropped the direct-reports filter at first passed it, as row security already limits a manager without codes to their reports. Meera was then given leave.view, attendance.view and timesheets.view, which show her everyone, and the mutation failed the test (3 requests of 2 people instead of Ravi's 2).
- **Scope.** people() in team mode filters on app.bound_user_reports() (a definer, a set evaluated once, 00102) and keeps the joiner rule; branch and department filters are not read. Team routes are `permission: self` with scope team, as the other team routes are; they reuse leaveOf, attendanceOf and timesheetsOf, so the counting rules stay the same as the company reports.
- **Definer change (00205).** It widens app.report_leave_days_inside to a caller's direct reports only; db test 223 shows another user gets null, and the Down puts back the old rule (223 then fails, as checked).
- **Web.** A browser screenshot showed "NaN" waiting hours: the mock and the test fixtures had a wrong field name. The fixtures are now typed with the generated report types, so the compiler catches such a mistake, and the browser check asserts the waiting hours.
- **Accepted.** Who counts is today's reporting line, not the line during the period (as Team attendance). No export, saving or scheduling for team reports.

## Z-40c2: project managers' utilisation and hours (IMP-335), self-review 2026-12-23

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Test order.** db test 224 was run red first (the functions did not exist), as was the web test. The Go test was written after the handler. Dropping the permission refusal failed it (200 for someone without the code); the project scope itself is in the definers, and db test 224 covers it: another manager's project and a manager without the code both give nothing.
- **Definers.** They mirror the company report's rules (employment days, the joiner rule, billable by the assignment on the work date, leave split at the period's ends) and the project dashboard's exposure (a person's whole week of hours). They read only the caller's tenant, are granted to acube_app only (the catalogue pins moved from 708 to 711), and the Down drops them (checked).
- **Shared formula.** availableHours is now one function for the company and project reports.
- **Accepted.** All-branch holders see only the projects naming them as manager here; they have the company report. A person on a managed project shows their hours on other projects too (totals only, as on the project dashboard).

## Z-40d1: reports exported as CSV, Excel or PDF (IMP-336), self-review 2026-12-23

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Test order.** db test 225 and the web test were run red first. The xlsxfile and report PDF unit tests were written before their code but first run only after it, as the cp17 Go suite was running; the PDF test then failed on its own expectation (the title is also in the document information) and now counts drawn text only. The integration test was written after the handlers. Ignoring the format (always CSV) failed it.
- **Migration slip, caught.** 00207's first draft copied 00187's Down sections, so goose refused it and a following `down` rolled back 00206 by mistake; 00206 was reapplied at once, 00207 rebuilt from the function's exact lines, and its Down checked (225 fails after it, passes again after up).
- **Safety.** Excel cells are inline text or plain numbers, never formulas; control characters XML cannot hold are dropped; long decimals (over 15 digits) stay text. The same permission, limits, expiry and audit apply to every format; the audit names the format, never the figures. An unknown format is 422 (not_allowed), as other enums.
- **Not browser-checked.** The mock personas hold no reports.export and the mock has no export route, so the File type control is covered by vitest with axe, not Playwright.
- **Accepted.** PDF prints "?" for characters outside WinAnsi (no font embedded); the time made is shown in UTC.

## Z-40d2: drill-down from a count to its people (IMP-337), self-review 2026-12-23

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Test order.** The web test was run red first. The Go test was drafted before the handler but first run after it (cp17 Playwright was running); its first run found a 500: the headcount query never named its $2, so Postgres could not type it; every query now names it. Ignoring the row choice failed the test (3 people for a count of 1).
- **Same people as the count.** drillOf selects from people() (cover, filters, joiner rule, position on the last day) with each report's own condition; the test compares every headcount row's count with its list, and the Coimbatore-only reader gets nobody in head office.
- **Generator collision, caught.** A `kind` enum of joiners and leavers renamed payroll's generated constants of the same values (the build broke); `kind` is now a pattern-checked string.
- **Web.** Counts are buttons only where the Reports page provides the drill context; the button's name begins with its visible number (WCAG 2.5.3). Saved and team reports show plain counts. The page's description now names the Excel and PDF exports (Z-40d1) and the drill-down.

## Z-40e1: scheduled report emails name the report; attachment choice and switch (IMP-338), self-review 2026-12-23

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Test order.** The database, Go and web tests were run red first. Ignoring the aggregate rule failed TestReportScheduleAttachment. Two owner-decided rule changes updated older tests, each with a comment: db/tests/110 and TestSavedReportSchedule (the notice now names the report and links to it) and saved-reports.test (the body now carries attachFormat null).
- **Grants.** Both new columns needed column-level INSERT and UPDATE grants for acube_app (found by 403s in the tests); the Down revokes them.
- **Name in a notice.** The saved report's name (1 to 100 characters, no control or bidirectional characters) now reaches the in-app notice and the email. Only recipients who can still open the report are told (unchanged), and the email is plain text with the subject from the template.
- **Self-inflicted stalls.** Two shell commands waited on standard input (a stray `cat` and a mistyped `psql`); stopped by task ID, nothing else affected.

## Z-41a: employee ID rules (IMP-339), self-review 2026-12-23

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Test order.** The database, Go and web tests were run red first. Ignoring the lock outcome failed TestEmployeeIDSettings.
- **Found by the tests.** lpad cuts a seven-digit number to six characters (ATS-100000 for 1,000,000): an app.employee_code_number helper now pads only below a million, used by the code function, the guard and the state. The first guard refused any code ahead of the counter for every role and broke 66 database tests whose fixtures insert codes as the owner; the rule now applies to bound transactions (the product's paths), and an owner-level insert moves the counter past its code, so numbers are still never reused.
- **Rule changes, with comments.** db/tests/04 (seven digits after 999999, by D-32 (3)). db/tests/16 gains the new audit action. db/tests/39's worker list gains five worker functions of Z-37 to Z-39, an existing gap that this full run caught.
- **Concurrency.** The prefix change takes the counter's row lock, as issuing a code does, so a first employee and a prefix change never cross.

## Z-41b: CTC bands by grade (IMP-340), self-review 2026-12-23

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Test order.** The database, Go and web tests were run red first. Skipping the handler's minimum check failed TestGradeBands. The database CHECK still refuses a zero minimum, but with a general message.
- **Found by the checks.** The first row policy read bands with `current_user_has_permission('payroll.salary.view')`, which allows branch-limited grants. It now needs all-branch payroll grants, like every payroll read. A "Set band" button whose accessible name did not contain its visible text failed axe (label-content-name-mismatch).
- **Rule changes, with comments.** The grades list's band status changes from not_set to payroll_only. masterdata_integration_test, structure.test and the mock were updated with comments. db/tests/16 gains payroll.ctc_band_set.
- **Data classification.** grade_ctc_bands is Sensitive (business-confidential), like project rates.
- **A side effect.** Opening the salary revision dialog reads the salary list for the band, so it records employee_salary.viewed, as opening the history does. This is accepted because the dialog shows that person's pay range.

## Z-41c1: skills and certifications (IMP-341), self-review 2026-12-23

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Test order.** db/tests/229, TestSkillsAndCertifications and z41c1-skills.test were written before the code they test. A mutation that skipped the HR read check failed the Go test (a colleague read 200, want 404).
- **Who.** The database decides: RLS on both tables (self, the reporting manager today, records viewers and managers covering the person), column grants that leave out the endorsement and verification columns, and two definer functions that refuse the employee endorsing or verifying their own. The handler maps them to 404 and 403.
- **Privacy.** The audit names the action only, never a skill or certification name. A certificate must be the person's own document and not rejected (checked by a trigger, 422 /documentId).
- **Found by the checks.** The idempotency pin rose from 67 to 71 for the four adds, with a comment. Two example IDs were registered in docs/api/EXAMPLES.md. Both tables were added to the data dictionary groups (Personal). A team page test's catch-all 500 also failed the new skills panel, so the test gained a skills route, with a comment. A browser locator matched help text as well as the badge, and was made exact.
- **Full suites (cp18).** The full Go suite found that Z-41a's counter rule made the seed's onboarding joiner take a code the seed later inserted. The joiner is now seeded last (commit 043decb6), and the demo test expects the next ID after the seed's codes, with a comment.

## Z-41c2: certification expiry reminders (IMP-342), self-review 2026-12-23

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Test order.** The Go and web tests were run red first (no CertificationsExpiring, no record-settings module). db/tests/230 was written after 00212. To make up for that, a mutation that dropped the "not yet past" condition failed it ("not 31 days before": the past certification was reminded). A mutation that skipped the handler's all-branch check failed the Go test (412, want 403).
- **A policy value is a setting.** The design's 60 days are not hard-coded. They are the new employee_records area, editable, versioned and lockable, as the owner's rule requires, and the Renew soon status reads the same value.
- **Found by the checks.** `date + $2` would not prepare without a type, so it is now `$2::integer`. A version count without a company filter counted both test companies. The policy settings area enum and the area-list test gained employee_records, with a comment. The catalogue (723), the audit list and the worker list were updated with history comments.

## Z-41d: passport and visas (IMP-343), self-review 2026-12-23

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Test order.** db/tests/231, TestPassportAndVisas and z41d-travel.test were written before the code they test, but were first run after it, so two mutations stand in for the red runs. Letting the manager read passports in the row policy failed db test 231. Letting the manager through the handler's read check failed the Go test (200, want 404).
- **Secrets.** The passport number is sealed like PAN. The Go test checks that the ciphertext does not contain the number and that the number reaches neither the audit log nor the logs. The reveal keeps its reason in the audit log, and is refused to the person themselves.
- **Found by the checks.** The audit-name list was out of sort order (pan_ comes before passport). Passports were classified Sensitive beside tax IDs, visas Personal. The idempotency pin rose from 71 to 73 for the two visa adds, with a comment. The employee records settings gained travelReminderDays, so the Z-41c2 Go and web tests send it, with a comment.
- **Found while reviewing.** Personal-data erasure (IMP-186) does not clear passports, visas, skills, certifications or family members. That is recorded as Z-41d2 rather than widened here, because erasure's categories are listed in IMP-186.

## Z-41d2: erasure of the profile extras (IMP-344), self-review 2026-12-23

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Test order.** 00214 was applied before db/tests/113 was extended. As a stand-in for the red run, 00214 was rolled down and test 113 failed: "the preview keeps her family member (expected 1, got null)". It passed again after 00214 was applied. The Go privacy test asserts profile_extras both in the preview and in the result. It passed after the Go template was rebuilt to version 214.
- **Scope.** The function bodies are exactly those of 00145, with the new deletes and counts added; Down restores them. The deletes are scoped by tenant and employee. The audit log keeps only the counts.

## Z-41e: "Ask HR to change" with the new value (IMP-345), self-review 2026-12-23

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Red first.**
  - db/tests/232 failed first because the column did not exist.
  - TestDetailChangeRequests and z41e-detail-changes.test were written before the code, and failed on the missing behaviour.
  - Mutations caught: the read policy opened to everyone (test 232: "a records manager sees the details request, not the PAN"), and the approval not writing the record (Go: "the legal name was not written").
- **Rule changes in existing tests, with comments.**
  - profile-changes.test now asks for a ticket for "Position": the permanent address sends its value.
  - db test 113 counts 3 profile extras.
  - The Go test expects one notice per request.
- **Found while building.**
  - The HR overview's "Bank detail changes" card, and Access › security requests, use the change request list. For a holder of both permissions that list now includes personal details requests, so the browser spec failed on the count. The client now keeps that list to bank and PAN requests, with a unit test.
  - The one-pending index was per type, so it would have allowed only one pending personal details request of any field. It is now per type and field.
- **Security.**
  - The guard keeps every value immutable once filed.
  - The decider must cover the person with the permission matching the type.
  - Deletion is only by the erasure (owner, with the erasing employee set) and only for personal details.
  - Notification titles and audit details carry no value.

## Z-51a: Help & support (IMP-346), self-review 2026-12-23

- **Codex** is unavailable until 11 Jan 2027; this is a self-review.
- **Red first.** The app-header test failed first, because the menu item was missing.
- **Accessibility.** It is a menu link, keyboard-reachable like its neighbours, and its icon is decorative.

## Z-51b: branch card figures and head (IMP-347), self-review 2026-12-23

Codex is unavailable until 11 Jan 2027, so this is a self-review.

- **Tenancy.** `app.branch_card_summary` filters on the bound company at every join (branches, employees, positions, calendars, geofences, legal details), and it returns no rows without organization.structure.view or .manage. `app_set_branch_head` locks the branch in the bound company and refuses another company's employee (23503 → 422). db test 233 covers both, including another company's employee and a user without the permission.
- **Exposure.** The definer function gives a structure viewer counts and the head's code and name only, never other employee data. The head's name is organisation information on the design's card.
- **Writes.** The column has no INSERT or UPDATE grant (test 233). The head is set at the branch's version (412 when stale), and only an actual change is audited, with the field name only.
- **Mutation.** Two mutations were caught: dropping the summary's permission gate (db test 233) and dropping the card figures in withSummary (the Go z51b test).
- **Checks run.** All pass:
  - db tests 233, 15 and 10 (catalogue 729);
  - static and contract checks, and sqlc;
  - Go org, contract, archtest and attendance;
  - vitest organisation and dashboard (167);
  - tsc and lint;
  - organisation and dashboard specs on desktop-light and mobile-light (36).
- **cp19.** The full Go suite passed before this unit: 71 packages, exit 0.

## Z-51c: shift ring and timeline (IMP-348), self-review 2026-12-23

Codex is unavailable until 11 Jan 2027, so this is a self-review.

- **Reads.** The card reads only the caller's own /me/attendance/days, which it already had access to. If that read fails, the card shows no ring and keeps its facts.
- **Correctness.** Times are converted to the company's time zone, and the unit tests cover Asia/Kolkata. A shift crossing midnight is not drawn as a timeline, and the ring is capped at 100%.
- **Accessibility.** The ring and timeline are images with text equivalents, and the tick labels are hidden from screen readers. The transition is off under reduced motion. Axe is clean.
- **Checks run.** All pass:
  - vitest dashboard (37) and organisation;
  - tsc and lint;
  - dashboard spec on desktop-light and mobile-light.
- **Follow-up from the browser check.** The first screenshot showed no ring, because the mock gave upcoming days no shift and dated its check-in 11 Dec. Upcoming weekdays in the mock now carry the shift, and the check-in is two hours before now. The tick labels were spread evenly rather than placed at their times; each tick is now placed at its own time, with the axis's end included. The dashboard and attendance specs (22) pass.

## Z-51e: working from home today (IMP-350), self-review 2026-12-23

Codex is unavailable until 11 Jan 2027, so this is a self-review.

- **Access.** The figure is read only with leave access (`can.leave`) as well as attendance access. The test checks that nothing is requested without it. The server's requestFilter enforces the same access.
- **Correctness.** Each person is counted once across their requests, and only requests covering today count, even if the list returns a wider overlap.
- **Checks run.** vitest reports (67), and tsc.

## Z-43a: employee import (IMP-351), self-review 2026-12-23

Codex is unavailable until 11 Jan 2027, so this is a self-review.

- **Tenancy and scope.** `app_import_employee` checks the binding and that records manage covers the row's branch, as `app_create_employee` does. The API also checks each branch code against the caller's grant. Departments, designations and managers are read under row security in the caller's company. `app.employee_codes_taken` answers only for a records manager, and only with codes that would collide anyway on the platform-wide unique index.
- **All or nothing.** The rows are saved in one transaction, only after a dry check finds no problem. The test checks that a file with problems saves nothing, and the mutation that let it save was caught.
- **A defect found while testing.** The first branch check called `app.records_manage_covers`, which acube_app may not execute (42501, answered as 403). It now uses `app.bound_user_covers_branch('employees.records.manage', id)`, as the asset import does.
- **Passwords.** A password column is refused, and the template has none.
- **Refactor.** The asset import now renders through the shared CsvImport, with the same words. Its tests (53) and the assets spec pass.
- **Checks run.** All pass:
  - db tests 234 (its permission-gate mutation was caught), 10 (731) and 16;
  - contract and static checks, and sqlc;
  - Go employees, contract and archtest;
  - vitest employees and assets, tsc and lint;
  - employees and assets specs on desktop-light and mobile-light (28).
- **cp19.** The full suites passed before this unit: Go 71 packages, vitest 1973, Playwright 433 (13 skipped).

## Z-43b0: bank account length (IMP-352), self-review 2026-12-23

Codex is unavailable until 11 Jan 2027, so this is a self-review.

- **Coverage.** Every entry path takes 9 to 18 digits: the contract pattern (the middleware answers 422 first), the handlers for HR's add and for an employee's change request, and both web forms. A grep for "4,34" and "4 to 34" finds nothing left.
- **Existing data.** Stored accounts are not checked again or changed, so payroll output for them is unchanged.
- **Tests.** The new tests were red first and pass now: the Go z43b0 test and the logic unit test. The old tests' numbers were lengthened, not weakened, each with a note.

## Z-43b: bank account import (IMP-353), self-review 2026-12-23

Codex is unavailable until 11 Jan 2027, so this is a self-review.

- **Scope.** The API checks each row with `app.current_user_covers_employee('employees.bank.manage', id)`, and refuses the caller's own record. Row security on employee_bank_accounts refuses the insert as well.
- **Mutations.** Each was caught:
  - saving while problems remain;
  - dropping the coverage check, caught by a same-company Pune employee under a head-office-only grant;
  - allowing the caller's own record;
  - dropping the required-column check in ReadCSV.
- **A gap found and fixed.** The first test used only another company's employee, whom row security already hides. So the coverage mutation survived until the branch case was added.
- **Secrets.** A number is sealed with the same binding as a single add. Problem messages never contain a number, and the test checks this for every number in a bad file.
- **Not done.** The employee import still has its own CSV reading; moving it to ReadCSV is a refactor that changes no behaviour, and is listed here.
- **Checks run.** All pass:
  - Go: employees (full), module, contract and archtest;
  - payroll's bank tests (the full payroll run hit the default 10-minute go test timeout while running TestLoanOnTheReducingBalance, with no failure; it is rerun at checkpoint cp20);
  - the contract check (one intended pattern warning), the static checks, and db tests 16 and 10;
  - vitest employees and assets (170), tsc and lint;
  - the employees spec on desktop-light and mobile-light (16).

## Z-43c and Z-43d: salary and opening leave imports (IMP-354, IMP-355), self-review 2026-12-23

Codex is unavailable until 11 Jan 2027, so this is a self-review.

- **Salary import (Z-43c).** Each row's CTC is split by the preview's own `split`. Its 422 becomes the row's problem through `authn.Refusal`, so the messages are the same as on the screen. Revisions are written by `insertSalary`, the single path's own function, under its lock. Mutations, all caught: saving despite problems; recording one's own salary; ignoring a revision already on record.
- **Opening leave import (Z-43d).** A defect was found while testing: the app inserts adjustments column by column (00024), so 00220 needed `GRANT INSERT (opening)`. The migration was still uncommitted, so it was rolled back, fixed and applied again. Mutations, all caught:
  - dropping the branch-coverage check (row security refused the insert as well);
  - allowing one's own leave;
  - ignoring an opening balance on record (the unique index refused it as well);
  - saving despite problems.
- **Tenancy.** People, structures and leave types are read under row security. Branch coverage uses `app.bound_user_covers_employee`. Salaries need payroll.salary.manage across all branches, as the single path does.
- **Duplication.** Each import's package keeps an eight-line helper turning problems into the contract's form. Moving it into `module` would add a module-to-api import that the architecture tests may refuse, so it is left as it is.
- **Checks run.** All pass:
  - Go payroll (full, 18 minutes, with `-timeout 25m`), leave (full), contract and archtest;
  - db tests 10, 16 and 235 (235 failed before 00220, as written first);
  - the data dictionary regenerated and its own test;
  - the contract and static checks, and sqlc;
  - vitest (the new tests), tsc and lint;
  - the payroll-setup and leave specs on desktop-light and mobile-light (6 and 14).

## Z-43e and Z-44a: year-to-date import, help desk notes and rating (self-review; Codex unavailable until 11 Jan 2027)

- **Year-to-date import (Z-43e).** Each run kind adds the opening at the point where it already reads its YTD from approved runs: monthly runs after the KL-104 HRA/basic query, off-cycle runs before `monthPaid`, and settlements after `settlementYTD`. The Form 130 draft prepends the opening as a pay line.
  - The first test data stayed under the rebate, so TDS could not move. The projected taxable pay still rose by exactly the imported amount, so the YTD was flowing through. I raised the figures above the rebate before the first green; no assertion was relaxed.
  - Self-review found that the Form 130 draft path had no test. One was added: the year's total paid and the TDS include the opening, and do not once it is removed.
  - Mutations, all caught: allowing one's own row; ignoring an approved run in a covered month; saving despite problems; dropping the opening from the draft.
  - Handover: a run is not refused for a month an opening covers.
- **Notes and rating (Z-44a).** Ratings live in their own table, written only by a definer. This keeps 00053's ticket status trigger, which refuses changes to a closed ticket, untouched. Notes are hidden from the requester by row security, not by the API, and db test 237 proves it as the requester.
  - Mutations, all caught: offering `rate` on an active ticket; dropping the `note` action.
  - Existing tests were updated, each with a comment: the handler's actions now include `note`, and a closed ticket's requester now has `rate`.
  - One defect was in my own test: 237 quoted its dollar-quoted `\set` values twice. Its first red run was a syntax error, so I fixed the test and ran red again; the red came from the kind check.
- **Defect found in review: retention.** `app.delete_helpdesk_tickets` (00089) purges tickets with their messages and events. The ratings table's foreign key had no cascade, so a rated ticket would have stopped the purge. I fixed 00222 while it was still uncommitted (down, edit, up):
  - the foreign key now cascades;
  - ratings refuse updates, and refuse deletes outside the purge.
  - Test 237 now purges a rated, noted ticket. It ran red against the old migration and green against the new one, and db test 113 passes.
- **Contract.** The rating example's comment contains a comma and had to be quoted in YAML flow style.
- **Checks run.** All pass:
  - Go helpdesk (both tests) and payroll z43e;
  - db tests 10, 16, 78, 236 and 237 (236 and 237 red before their migrations);
  - the data dictionary regenerated, with both tables grouped and classified;
  - the contract (one intended warning, from the bank number pattern) and the static checks, and sqlc;
  - vitest for help desk and YTD (50), tsc and lint;
  - the payroll-setup and help desk specs on desktop-light and mobile-light (8 and 8).
  - The full payroll package result is recorded with the commit.

## Z-44b: help desk ticket attachments (self-review; Codex unavailable until 11 Jan 2027)

- **Pattern.** This follows leave documents (00168, Z-30a2): a files table with a definer guard, append-only triggers, a purge trigger that removes the file and queues its object, and a new branch in `app.bound_user_reads_file`. The new function body is 00168's, with the branch added, built by script from that migration. Db tests 187 (leave documents) and 238 both check that the function still knows `leave_document`, and 187 passes.
- **Access.** Reads are proven in the Go test: the requester and the handler open both files; another queue, a colleague and another company get 404.
- **Uploads.** `mayUpload` lets anyone signed in upload `ticket_attachment`, a deliberate widening: users without an employee record raise tickets. Abuse is bounded by the upload rate limit and the five-file cap. An attached file must be the caller's own, ready and unattached.
- **Mutations, all caught:** offering `attach` on a full ticket; letting a sixth file through. The second was also refused by the database guard, and came back as 422.
- **Existing tests updated, each with a comment:**
  - the action lists now end with `attach`;
  - files_integration_test used `ticket_attachment` as its example of an unknown purpose, and now uses `payslip`;
  - the policy test's count went from 6 to 7.
- **Contract.** The new example file ID is registered in docs/api/EXAMPLES.md. The FilePurpose value is approved in approved-breaking-changes.txt.
- **Checks run.** All pass:
  - Go helpdesk and files (full), archtest and contract;
  - db tests 10, 16, 78, 113, 187, 237 and 238 (238 red before 00223);
  - the data dictionary regenerated, with the table grouped and classified, and its own test;
  - the contract (one intended warning, the bank pattern) and the static checks, and sqlc;
  - vitest for help desk, files and leave documents (83); tsc and lint;
  - the help desk spec on desktop-light and mobile-light (8).

## Checkpoint cp20 (full suites)

- **Go.** All packages pass. The first 28 ran before Z-43e, Z-44a and Z-44b; payroll (947 s), helpdesk and files were rerun in full after them; the rest ran in foreground batches after the background run was killed by memory pressure while the session sat idle.
- **Vitest.** 229 files, 1990 tests, all pass.
- **Playwright.** 454 tests on desktop-light and mobile-light: 441 passed, 13 skipped (the same intended skips as cp19), exit 0, in 46.7 minutes.

## Z-50a: trial and seat limits (self-review; Codex unavailable until 11 Jan 2027)

- **Where the rules live.** The state and the seat count are computed in the database (`app.tenant_plan`), so the platform page, Z-50b's banners and its enforcement all read the same answer. The seat guard is a trigger on employees, so no path (create, import, joiner activation) can go past the limit.
- **SQLSTATE.** ACB14 is new; ACB07 to ACB09 were free, but I took the next code after the highest in use (ACB13) so the gaps stay unassigned.
- **Platform access.** Setting limits uses `platform_status_change_start`, which checks the verified session and the reason and locks the company row. `app.tenant_plan(uuid)` has no grant to the app; the app reads only its own company's plan, through `app.current_tenant_plan()`.
- **TDD.** Db test 239 and the UI tests were written first and ran red. The Go integration test was written after the handler, against my own rule; a mutation shows it catches a missing 22023-to-422 mapping (the 500 that results fails it).
- **Testing the seat guard.** Db test 239's success path only checks that the seat guard does not refuse: the identity guard refuses every direct insert into employees anyway. Creating employees through the API at the limit is tested in Z-50b, where the 409 is added.
- **Contract.** Two flow-style descriptions containing commas needed quoting. The two new operations are in the served-operations test (both need a platform session).
- **Checks run.** All pass:
  - Go platformadmin (full), with one mutation caught;
  - db tests 10, 16, 86 and 239 (239 red before 00224);
  - the data dictionary regenerated and its test;
  - the contract (one intended warning, the bank pattern), the static checks and sqlc;
  - vitest for the platform screens (54), tsc and lint;
  - the platform spec on desktop-light and mobile-light (10).

## Z-50b: enforcing the trial and seat limits (self-review; Codex unavailable until 11 Jan 2027)

- **A defect found by the test.** `app.current_tenant_read_only()` was first written STABLE. It is read in the binding's own statement, after `app.bind_session`, and a STABLE function uses the statement's starting snapshot, so it never saw the binding: read-only never applied. The integration test caught it (201 where 409 was due). It is VOLATILE now, as `app.bound_session_former` is, and db test 240 checks the volatility so it cannot slip back. 00225 was uncommitted: I ran goose down, edited, and up.
- **One place for each rule.** Read-only is checked in `boundOnce`, as former access is, and the idempotency middleware neither reserves nor replays a key for a refused change. The seat refusal is worded in `module.Respond`, so no handler can answer 500 for it.
- **Lists that can drift.** A unit test checks every name in the read-only list against the contract (each must be a change), and checks that every `export*` operation is a POST.
- **The banner is best effort.** The plan is read on the web server only for those with `organization.settings.view`; any answer but 200 shows no banner, never an error page. The e2e mock answers 404, so pages there show none.
- **TDD.** Db test 240 ran red before 00225. The Go test ran red (500 at the seat limit) before the mapping. The web logic tests ran red before plan-logic existed.
- **Checks run.** All pass unless stated:
  - Go z50b and the authn unit tests;
  - db tests 10, 239 and 240 (240 red before 00225);
  - the contract (one intended warning, the bank pattern), the static checks and sqlc;
  - vitest for plan, session, employees, onboarding, lib and shell (254), tsc and lint.
  - The full Go suite is checkpoint cp21, recorded below.

## Z-52a: policy settings changes dated ahead (self-review; Codex unavailable until 11 Jan 2027)

- **One rule path.** A dated save runs the owning handler unchanged inside a savepoint, so every rule of the save holds: its permissions, values, If-Match, the database's CHECKs and triggers. Nothing is copied into a second validator. The handler's own audit event is rolled back with it; only `policy_setting.change_scheduled` stays.
- **Order of refusals.** The first version read the settings before running the save, so a salary reader got 404 (from the capture function's ACB04) instead of the save's 403. The integration test caught it. The save now runs first, and the "before" is read after the rollback.
- **A gap found in review.** A company with no settings row yet would have passed the "fits" check (an UPDATE of nothing) and been marked applied on the day with nothing written. Now:
  - scheduling refuses with 22023 `policy_schedule_first_save`;
  - the row writer fails when it writes no row, so the worker blocks the change instead.
  Db test 241 covers both, with the row deleted in a rolled-back transaction.
- **Tenancy and rights.** The table is SELECT-only for the app, and RLS limits it to the bound company. Rows are written only by the three definer functions, which check the area's owner across all branches. Applying is the worker's alone. Cancel looks the change up within the bound company and checks it belongs to the area in the path (404 otherwise).
- **Dynamic SQL.** `app.policy_setting_write_row` quotes every identifier with `%I` and takes the values through `jsonb_populate_record`. It refuses system columns and any name that is not a live column of the store table.
- **Enum names.** The new `state` enum adds a second `blocked` value, so the generator now prefixes the integration reason constants (`api.IntegrationReasonBlocked` and the rest). `internal/activity/integrations.go` was updated mechanically.
- **Words.** The "Cancel change" button's accessible name is now "Cancel change from 1 Jan 2027": axe (label-content-name-mismatch) refused the first name, which did not contain the visible text.
- **TDD.**
  - Ran red first: db test 241 (before 00226), the policy settings page and apply-from tests, and the claim settings test.
  - The Go integration test was written after the wrapper, but it found the refusal-order defect.
- **Checks run.** All pass:
  - Go reimbursements z52a with TestClaimSettings, and vet for every package;
  - db tests 10, 16 and 241 (241 red before 00226);
  - the data dictionary and its test, the audit-actions, permission, query, down-guard and sqlc checks;
  - the contract (one intended warning, the bank pattern);
  - vitest for policy-settings and claim-settings, tsc and lint;
  - the policy settings Playwright spec on desktop-light and mobile-light (4).

## Z-52b: "Apply from" on the owning settings screens (self-review; Codex unavailable until 11 Jan 2027)

- **One pattern.** `useDated` (apply-from.tsx) gives each form:
  - the day to send, and its check;
  - the refusal words and the saved words;
  - a reset, and the control.
  Each client function takes the day as an optional last argument, so every existing caller is unchanged.
- **Hooks.** Each form calls `useDated` before its early returns. The area it needs comes from the policy settings load, which the forms already had or now have, so the order of hooks never changes.
- **Weekly offs.** The worker's write fires the same recount trigger (00170) as a save made now, so people are recounted and told on the day.
- **TDD.**
  - Ran red first: the tests for RecordEditor, attendance rules, weekly offs, timesheets, statutory outputs and payroll settings.
  - The leave policy test was written with its implementation in one step and was not run red on its own.
- **Not in the browser suite.** The six screens are checked by component tests with axe. The e2e mock lists no claims or timesheet area, so no browser spec shows the control on them; the Policy settings spec shows the dated list.
- **Checks run.** All pass:
  - vitest for organization, attendance, leave, timesheets and payroll (424 in payroll alone), plus the policy settings tests;
  - tsc and lint.

## Checkpoint cp21: the full Go suite (after Z-50b, during Z-52a and Z-52b)

- **Every Go package passed** (integration tag, -p 1, -count=1), in batches:
  - authn (970 s), employees, org, onboarding, module, every platform package, identity, platformadmin;
  - payroll and its packages (566 s, before the Z-52a wrapper);
  - access through reimbursements, which ran with the Z-52a code. One batch was stopped by the session's low-memory guard during reports, and the rest ran again in smaller batches;
  - reports, settlement, settlementdoc, timesheets, isolation, serve, testdb, apitest and cmd/api, which ran after migration 00226 was revised.
- **Not packages.** The batch's `./internal/devicesim/...` path was wrong (it is `internal/devices/devicesim`, which has no tests), and `./internal/perf/...` matched no package under the integration tag. Neither is a test failure.
- **Not rerun after the wrapper.** The payroll packages ran before `module.Base.Write` gained the Effective-From path. That path changes nothing when the header is absent, and payroll's settings save is covered by the web tests and by the same wrapper's reimbursements integration test.

## Z-51f: "Get ready for day one" (self-review; Codex unavailable until 11 Jan 2027)

- **No new write paths.** The steps reuse ContactCard, BankChangeDrawer, PanChangeDialog, AadhaarCard (me) and DocumentsPanel (me). The server's rules for each are unchanged, and nothing runs before sign-in (X-25 holds).
- **Accessibility.** The steps are an ordered list labelled "Steps", with `aria-current="step"` and "Done" in text for the first two. The step heading says "Step n of 5", so it never repeats the uploads panel's own "Documents" heading (found by the test). Axe is clean in the test.
- **TDD.** welcome.test.tsx ran red (no module) before welcome.tsx existed.

## Z-91a: the stuck-object alert (self-review; Codex unavailable until 11 Jan 2027)

- **Once only.** The alert fires on `attempts = 10` exactly; `file_object_purges_due` never offers a row at 10 or more, so a normal sweep cannot reach 11. A manual retry past 10 adds no second alert (test 242).
- **No file names in the log.** The details carry only the kind and the count; the company is the row's target.
- **Grants unchanged.** `CREATE OR REPLACE` keeps the worker-only EXECUTE; tests 10, 39 and 113 pass. Test 39's pinned worker list lacked 00226's `apply_policy_setting_changes` (a miss in Z-52a's own checks), so it was added with a comment.
- **TDD.** Test 242 ran red (no alert, "expected 1, got 0") before 00227; the label test ran red before the wording.

## Checkpoint cp21 (web), after Z-52: results

- **vitest:** full suite, 233 files, 2014 tests passed (exit 0).
- **Playwright:** full suite on desktop-light and mobile-light, `--workers=1`: 441 passed, 13 skipped (the real-API journeys, which need a live API), 0 failed (exit 0, 30.1 min).

## Z-51g: the Today card's location (self-review; Codex unavailable until 11 Jan 2027)

- **No new data.** The branch comes from /me/profile, already loaded for the hero, and the side from the punch's `location`. No coordinates are shown, and none are stored (Z-33a).
- **Layout.** The dl moved from 3 columns to 2 so the long branch name has room; `break-words` replaces `truncate`, so nothing is hidden. Checked in the dashboard spec on desktop-light and mobile-light.
- **TDD.** z51g-location.test.tsx ran red (3 failed) before the change; the dashboard tests (40) pass, and so do tsc and lint.

## Z-51h: attrition by branch (self-review; Codex unavailable until 11 Jan 2027)

- **No new figure.** The same movement report and rolling definition as the KPI, narrowed by branchId. The server applies the viewer's grants, so no branch beyond them is requested or shown.
- **Requests.** One per branch row. The loader is keyed on the branch ids and the period, so it does not refetch on other renders. A failed branch shows a dash, not the whole card's error.
- **TDD.** z51h-branch-attrition.test.tsx ran red (no column) before the change. The report tests (68), tsc, lint, and the people overview spec on desktop-light and mobile-light (27 passed, 3 skipped) all pass.

## Z-51i: recent employee activity (self-review; Codex unavailable until 11 Jan 2027)

- **Access.** The card renders, and the request is made, only with `audit.view`, which the API also enforces (all-branch grant, IMP-065). The second test pins that nothing is requested without it.
- **No personal data beyond the audit log's.** It shows the actor's display name and the action, never the details payload.
- **TDD.** z51i-recent-activity.test.tsx ran red (1 failed) before the card. The report and activity tests (77), tsc, lint and the people overview spec (2 passed) pass.

## Z-51j: KPI comparisons (self-review; Codex unavailable until 11 Jan 2027)

- **Same definitions.** Closing headcount and rolling12 come from the movement report (D-24 (2)) under the same scope as the KPIs. lastMonth handles January (December of the year before) and month lengths, both pinned by the unit test.
- **Failure.** It is a separate load, so its failure cannot hide the KPIs.
- **TDD.** z51j-kpi-deltas.test.tsx ran red (countDelta missing) before the change. The report tests (72), tsc, lint and the people overview spec (2 passed) pass.

## Z-91b: visa column rename and cp22 database findings (self-review; Codex unavailable until 11 Jan 2027)

- **Why a rename, not an exemption.** The rule is a schema invariant with no exemptions in test 01. A date named `_until` would mislead the next reader into treating it as an instant.
- **Safety.** RENAME COLUMN keeps constraints, indexes and column privileges. The two functions were dumped from the database and recreated with only the column name changed; Down restores both. Tests 01, 14 and 231 pass; the data dictionary is regenerated and its test passes; the down-guard and query checks pass.
- **Lesson.** Z-41d and Z-52a ran only their targeted database tests, which is how four checks (tests 01, 14, 39 and 95) slipped until the full run. The tiered plan (owner, 2026-12-20) accepts that; the full suite at each checkpoint catches it.

## Checkpoint cp22 (database), after Z-91a and before Z-91b

- **Full suite (`db/scripts/test.sh`, migrations up, down to zero, up; 254 files):** 251 passed and 3 failed (01, 14 and 95), plus the 100-way concurrency check. All three failures were stale checks from earlier units, now fixed (Z-91b). Each passes alone: 01, 14 and 95, with 10, 39 and 231 rerun after 00228.
- **The run was not clean at the end.** 00228 was applied to acube_test while it ran, so a full rerun is due at the final checkpoint (Z-90).
- **Go:** TestPassportAndVisas and TestCertificationReminders pass on the template at 228; vet passes for employees.

### cp22b: clean full database rerun (after Z-91b)

- **`db/scripts/test.sh` (migrations up, down to zero, up; 254 files):** all 254 passed, plus the 100-way concurrency check ("ALL DATABASE TESTS PASSED", exit 0). This closes the cp22 rerun noted above.

### Z-91c self-review (Codex unavailable until 11 Jan 2027)

- **Tenancy and scope:** the query runs in the bound read transaction, so row security scopes it to the tenant. `leave.OwnEmployee` restricts it to the caller's own employee row. The joins carry tenant_id. No other person's hours can be read, and the test checks that.
- **Correctness:** the month comes from the tenant's time zone, as elsewhere; the month filter is a half-open range. Sums are cast to float8 to match the schema's numbers. The HAVING clause drops zero-hour projects.
- **Contract:** additionalProperties false, month pattern `YYYY-MM`, 409 as on the sibling operations. The contract checks pass, with no breaking change.
- **UI:** the hours load separately, so a failure never hides the projects. The by-client list sums by client id. Numbers use en-IN grouping.
- **Checks run:** timesheets integration package and api package pass; vitest features/projects 84 passed; tsc 0; lint 0; contract checks pass; Playwright projects-pages 14 passed (desktop-light, mobile-light).

### Z-52c self-review (Codex unavailable until 11 Jan 2027)

- **Authorization:** the page offers saving only to all-branch projects.master.manage holders, matching the API's settingsWrite (scope all). The API refuses everyone else whatever the page shows. The read needs projects.master.view; the planner card is shown only with projects.assignments.view, as its GET requires.
- **Concurrency:** one record, two cards. Each save bumps a shared tick that reloads both cards, so the second card's If-Match is the new version (tested). A stale or conflicting save reloads the card and drops the draft.
- **Validation:** whole numbers and half-hour steps as the contract's descriptions say. The API stays the authority (422 per field, worded "Check this value.").
- **Migration 00229:** data only (one area's screen path), with the local-only Down guard and the fix-forward header. No functions, grants or columns change, so tests 10, 14, 39 and 95 and the data dictionary are untouched.
- **Checks run:** db test 243 red, then green; down-guard check passes; goose up to 229; Go template rebuilt at 229; vitest features/projects and policy-settings 102 passed; tsc 0; lint 0; Playwright projects-pages and policy-settings-page 20 passed (desktop-light, mobile-light).

### Z-52e self-review (Codex unavailable until 11 Jan 2027)

- **Process note:** these screens were wired before their tests were written. The tests were then written and run against the committed (HEAD) screens: all five failed. The change was then restored and they passed. That is recorded here rather than claimed as test-first.
- **Safety:** the lock read only removes the ability to save; it never grants one. The hook ignores a malformed or failed reply (for example, the organisation test's catch-all fake), so no screen breaks when the policy list is unreadable.
- **Hooks order:** each `useAreaLock` call sits before any early return.
- **Checks run:** vitest exits, helpdesk, organization, notifications and policy-settings (312 passed after the fix); tsc 0; lint 0; Playwright exits-pages, helpdesk-pages, notifications-pages and organisation-pages 66 passed (desktop-light, mobile-light).

### Z-52d self-review (Codex unavailable until 11 Jan 2027)

- **Authorization:** the page renders the editor only with all-branch onboarding.manage, which is the API's rule for both GET and PUT. The API is still the authority.
- **Data safety:** existing item keys are kept as they are; only new items get a key, made distinct against every key already in the draft. The server refuses duplicates anyway (422 /template, worded).
- **Concurrency:** one If-Match save. A stale or conflicting reply reloads the settings, and the form remounts on the new version (keyed by version).
- **Accessibility:** each item and agenda entry is a fieldset with a legend; each remove button names its item. The axe check passes in the component test.
- **Checks run:** db test 244 red, then green; down-guard check passes; goose up to 230; Go template rebuilt at 230; vitest features/onboarding 49 passed; tsc 0; lint 0; Playwright onboarding-pages and policy-settings-page 11 passed (desktop-light, mobile-light).

### cp23 checkpoint (2026-12-23)

- vitest 241 files and 2,042 tests passed; Playwright 447 passed and 13 skipped in six batches, after a full run was stopped by low memory; Go vet clean, and every Go package passed in batches. Details are in TEST_REPORT.md under "Checkpoint 2026-12-23".

## Z-92a to Z-92f and Z-92a2: the owner's answers of 2026-12-23 (self-review; Codex unavailable until 11 Jan 2027)

- **Tenancy:** every new table has the tenant policy, and no runtime role reads `report_deliveries`. Each new definer checks its binding or its caller's role; the delivery functions are split between acube_worker (claim, link) and acube_app (bind, queue).
- **Security, Z-92a2:**
  - the delivery token never leaves the worker, `bind_session` refuses it, and it binds once;
  - the two-step need, the user's status and access, and report visibility are checked again when the session binds;
  - the file is built under row security;
  - `app.queue_report_file` checks the type, the extension and the size;
  - the mailer attaches a file only for a `report_file` payload in a notification row, so the company's switches and the recipient's email choice still apply.
- **Findings fixed during the work:**
  - acube_app lacked SELECT on `sessions.purpose`, which made `/me/sessions` answer 500; it is now granted;
  - an IF condition holding a CASE broke the PL/pgSQL parse;
  - the audit name moved from the application allowlist to the database, because no API operation sends it;
  - test 16 lacked the 00235 and 00236 names; fixed in f36c77a3, found by checkpoint cp25.
- **Not reviewed by a second model;** recorded here as the review gap.

## NFR-009, SEC-005, PAY-010, HR-016, LVE-006, PAY-012, NFR-008 and NFR-004 (2026-12-24; self-review, Codex unavailable until 11 Jan 2027)

- **Tenancy and access:**
  - HR-016's two tables have the tenant policy, with reads by self, records.view or records.manage and writes by records.manage only. Without either permission a caller gets 403; outside their scope, 404.
  - `app.team_away` is SECURITY DEFINER for acube_app only. It shows no leave type or reason and caps the window at 14 days.
  - `/me/tax-statement` reads only the caller's own employee record, through `leave.OwnEmployee`, as the estimate does.
- **Correctness:**
  - PAY-012's step amounts are computed from the same values the engine subtracts, and the statutory tests still pass with the totals unchanged.
  - The statement reuses the estimate's inputs through one shared function (`myTaxInputs`), so the two cannot drift apart. The estimate's integration tests passed after the refactor.
  - The months left start from the later of this month and the month after the last disbursed one.
- **NFR-008, migration 00240:**
  - Changing the column collation could make SQL that sorts or compares these names against other-collation text ambiguous (42P22).
  - A scan found no UNION or CASE mixing them, and the full suites ran after the change.
- **NFR-004 seed:** it switches off two per-row guards on synthetic rows only, inside the test database, and switches them back on before timing.
- **Not reviewed by a second model;** recorded here as the review gap.

## KL-116 parts 1 and 2, IMP-390 and D-56 (2026-12-24; self-review, Codex unavailable until 11 Jan 2027)

- **Tenancy and disclosure:**
  - **The status reads** (`app.admin_second_admin_status`, `app.admin_company_suspension_status`) are SECURITY DEFINER for acube_app only. They are revoked from PUBLIC and acube_platform, and read the caller's tenant from the bound session.
  - **Who sees the suspension read:** only the person's restricted set, or whoever filed the request. Everyone else gets the same empty row, and the card renders nothing, so the read can't be used to learn whether a person is under recovery. The person is excluded explicitly.
  - **The platform lists** carry the company, the reason code, the time and the status only. TestCompanySuspensionRequest asserts that neither name appears in the body.
- **Authorization:**
  - The company operations require all-branch `access.roles.assign` (second admin) or `users.manage` (suspension) before any database call. The database functions check eligibility again, so a caller who passes the API gate but fails the rule gets a single 409, not a leak.
  - Cancelling refuses an unknown request, the target, or a caller outside the set with the same 404.
- **Races:**
  - Suspending re-checks eligibility under the company lock in the existing 00009 function, and answers `409 no_longer_eligible` when it dismisses instead.
  - A decision on an already-decided request is `409 already_decided`. Both are tested.
- **UI:**
  - Axe caught a button whose name lacked its visible words, and it was fixed.
  - Two width problems were found and fixed:
    - IMP-390: every app page was 8 px too wide on phones;
    - an `sr-only` span inside a scroll region made the region wider than its parent.
- **D-56:** the suggestion lists come from a read every default role holds. A refused read degrades to no suggestions, and nothing is stored as a value ID.
- **Not reviewed by a second model;** recorded here as the review gap.

## Self-review: D-52 IP allow-list (IMP-393, IMP-394), 2026-12-24

Codex is unavailable until 11 Jan 2027, so this is a self-review.

- **Tenancy:**
  - Every read and write goes through definer functions keyed by the bound session's company (`app.admin_*`) or by a verified platform session (`app.platform_*`). The tables have no direct grants.
  - The sessions guard reads the company of the user being signed in, never a caller-supplied company.
- **Bypass paths:** enforcement sits on `sessions` INSERT for `purpose = 'web'`, so password, Google, two-step completion and invitation acceptance all pass the check. Report delivery sessions are exempt by design. Existing sessions are not cut off (IMP-393), which the screen says.
- **Address source:** the Go layer reads the caller's address with `ratelimit.ClientAddr` behind the trusted proxies only. An unknown address is refused while the list is on, so a missing header fails closed.
- **Enumeration:** the specific 403 is given only after the password verifies. A wrong password still gets the generic 401, so the refusal does not reveal accounts.
- **Lockout:**
  - Self-lockout is a 409 until confirmed, for both the saver and the approver.
  - A single-admin company can't turn the list on.
  - The platform switch-off (IMP-394) is the last resort.
  - The platform learns only whether the list was on.
- **Audit:**
  - Every change, request, decision and refusal is recorded.
  - Invitation and two-step refusals are not audited, because no session exists yet. The password sign-in check comes first in both flows and records the refusal.
- **Findings:** none open. One gap was found during the unit and closed in part 2: there was no recovery path.

## Self-review: NFR-004 report performance (IMP-387, migrations 00246 and 00247), 2026-12-24

Codex is unavailable until 11 Jan 2027, so this is a self-review.

- **Access is unchanged:**
  - `app.report_timesheet_lines` repeats the timesheet row policy's tests (all-scope view, own, reports, branch cover, approver of a submitted week). Test 260 proves it returns the same lines as the direct read under the policy, for four kinds of caller.
  - `app.bound_user_covered_employees` (00247) keeps its signature and grants. Test 124 still proves it equals the row check for every employee.
  - The new helpers are granted to acube_app only (test 10 pins this).
- **Tenancy:** every helper reads the bound session's company. None takes a company argument.
- **Planning:** `plan_cache_mode = force_custom_plan` is `SET LOCAL` inside the report's own transaction, so it can't leak to other requests on the pooled connection.
- **Equivalence assumption:** the set form of the covered-employee check relies on at most one current position per employee. The exclusion constraint on `employee_positions` guarantees that, and the old `LIMIT 1` relied on it too.
- **Gates:** the full Go suite ran after 00247. One stale pin was found, unrelated to this change: the policy area count missed D-52's `ip_allowlist`. It's fixed in d3ed730a.
- **Open:** year ranges and the all-branch utilisation month are over 300 ms (KL-180). They are measured only on the development laptop.
- **Not reviewed by a second model;** recorded here as the review gap.

## Self-review: D-61 project extras and the all-branch scope sweep (migrations 00248 and 00249), 2026-12-25

Codex is unavailable until 11 Jan 2027, so this is a self-review.

- **All-branch scope sweep (cf5403dc):** pages whose API refuses a branch-limited grant now offer their controls only to all-branch holders (`canAll`), and the menu hides them (`allBranches`). The API still enforces it; the web change only removes controls that would always fail.
- **Work percent (00248):**
  - HR sets it through `app.app_set_employee_work_percent`, with the same record checks, version and field-name audit as the employment type. It is a planning input only; no pay or leave rule reads it.
  - `app.employee_work_percents` answers project readers only (ACB04 otherwise) and filters by the bound company. Test 262 covers both.
- **Staffing requests (00249):**
  - Row security: the requester and holders of `projects.assignments.manage` covering the project read a request. Only the project's manager inserts one, in their own name. Only assignment managers close it, once, as the bound user (the trigger). Test 263 covers each refusal and another company.
  - A project-scope holder of `projects.assignments.manage` who manages the project may close their own request. They could assign the person anyway, so this grants nothing new.
  - The notice to HR goes to all-branch holders of `projects.assignments.manage`.
- **Two findings, fixed before the commit:**
  - The queue relied on a `UNION ALL` keeping the order of its two halves; it is now two queries.
  - An empty queue answered `"data": null`; it now answers an empty list, pinned in TestStaffingRequests.
- **Not reviewed by a second model;** recorded here as the review gap.

## Independent agent review: demo data loader (IMP-415 to IMP-417), 2026-12-28

Codex refused (usage limit until 2027-01-11). A separate agent, given the code and questions but not the author's conclusions, read the change. Seven findings, each checked against the code:

1. **Medium, fixed:** the advisory lock in `billing.go` did not close the race with `app.close_rates_when_unbillable`; an open rate could stay on a non-billable assignment. Reproduced by a test, then fixed in 00293.
2. **Medium, fixed:** 00292 also changed years before a type's first use, and types that had days while off. Narrowed; db test 300 extended.
3. **Medium-low, fixed:** a load stopped between disabling and enabling a demo user could never go on. The user is enabled first now; in `TestDemoDataLoad`.
4. **Low-medium, fixed:** a load that another start had taken over could go on and sign in again. It stops; `demodata_test.go`.
5. **Low, accepted:** a device push secret is among the kept answers until the load is done. Demo company only, no role can read the table (IMP-415, known limits).
6. **Low, fixed:** ending a load of a company suspended meanwhile was refused, so its authenticators stayed. db test 299 extended.
7. **Low, accepted:** an answer lost for longer than the replay window can stop a load for good (IMP-415, known limits).

Found clean: other companies and existing users, the password, run credential, sessions and authenticator secrets, starts at the same time, and the in-process path's controls.
