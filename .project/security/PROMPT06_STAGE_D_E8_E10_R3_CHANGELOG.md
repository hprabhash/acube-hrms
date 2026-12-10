# Changelog: Stage D and E8–E10 consolidated proposal, r2 to r3

- **Date:** 2026-12-08.
- **r2 (unchanged):** `.project/security/PROMPT06_STAGE_D_E8_E10_CONSOLIDATED_PROPOSAL_REVISED.md`. SHA-256 `c2fcb79c58c7cc837a7d30e73b03a39dfde629b1718361c98f7a92544b90425e`.
- **r2 changelog (unchanged):** `.project/security/PROMPT06_STAGE_D_E8_E10_REVIEW_CHANGELOG.md`. SHA-256 `ecde3fe8cfc3ef00830e4c92e8c210b391e93a76fbe113ce0404573b447f3dfb`.
- **r1 (unchanged):** SHA-256 `26dfd39e8b7c961929f41e5a3903aa17c5e1ce35233ed405a24f21d7a27e0a50`.
- All three checksums were recorded before r3 was written and checked again afterwards.
- **r3:** `.project/security/PROMPT06_STAGE_D_E8_E10_CONSOLIDATED_PROPOSAL_R3.md`. It started as a byte copy of r2 and was edited only where listed below.
- **Scope:** two review findings:
  1. E10 validation and attempt counting;
  2. `security.action_refused` recipients.
- **Status:** documentation only. **No decision is approved, and no implementation is authorized.** The owner checklist (§G.8) is empty, and every decision still says implementation authorized: NO.

## 1. Sources inspected for r3

| Source | What was read | Used for |
| --- | --- | --- |
| r2 and its changelog | In full | Baseline. Every E10 and notification passage was located |
| v16 `docs/security/TENANT_CONTEXT_DESIGN.md` | Enrolment rules (§11.6, around "Platform admins"); D-6; §11.7 grant transitions; §11.17 restricted-actor refusal sentence, the suspension "target is excluded" and notification rules; P37; Codex v16 WF-01b | Finding 2: v16 notifies "the other admin-equivalent users" without considering the target. Only the suspension rule excludes a target expressly. D-6 requires audit only |
| `openapi/openapi.yaml` | `startPlatformTotpEnrolment`, `confirmPlatformTotpEnrolment`, `Conflict`, `Unauthorized`, the `csrfToken` scheme | 409 uses the generic `Conflict` with no specific code. CSRF is a security scheme |
| `docs/api/ERRORS.md` | Whole file | `malformed_request` (400, invalid JSON) and `validation_failed` (422) exist. No CSRF failure code is listed. 429 lockouts "see `Retry-After`" (U-11, unchanged) |
| `docs/api/README.md` | Conventions, rate limits | No handler exists. Server types are generated from the contract. Rate-limit numbers are pending |
| `docs/api/AUTHENTICATION.md` | §1 CSRF | `X-CSRF-Token` plus the `Origin` check. No failure status is defined |
| `docs/api/TOOLING.md` | Generator table | `oapi-codegen` is proof only. No validator is chosen |
| 00008 | `platform_start_totp_enrolment`, `platform_confirm_totp_enrolment`, `platform_otp_failure`, `platform_record_two_step_failure`, `token_hash`, `new_token` | The confirmed check precedes the code check. `token_hash` returns NULL for anything other than 64 lowercase hex characters. The code is 32 random bytes in hex |
| Decision status | A3 (D22), P3 | D22 values only. Rate-limit numbers pending. The naming proposal's recipients are not listed as approved |
| Naming proposal §3, §4 | Recipient table | `security.action_refused`: "Active admin-equivalent users other than the actor". This is a proposal |
| `db/scripts/check-audit-actions.mjs`, `db/tests/16_audit_events.sql` | Checked in r2; not re-read in full for r3 | No r3 change touches the audit name lists |
| `CANDIDATE_R1_APPROVAL.md` | §3.3, §4 | E10 is still blocked; 16-05 is still design reference only |
| `apps/` | Directory listing | Only `web`; no Go code |

## 2. Finding 1: E10 validation and attempt counting

**Contradiction.** r2 made `enrolmentCode` a required string with `maxLength: 64`. It also promised that missing, non-string, malformed and overlong values all receive 422 `enrolment_code_invalid` and are counted (§C.2 schema description and "Mapping", the §C.5 row "missing or not a string (the handler passes an empty value): +1", and §G.2). Ordinary schema validation rejects missing, non-string and overlong values before any handler runs, so nothing could count them.

**Second inconsistency found while checking.** r2 §C.4 said that after confirmation "any replay gets 422". §C.5 and 00008 return `confirmed` (409) before the code is checked. Corrected to 409.

**Decision taken in r3.**

- An operation-specific pre-validation path was evaluated (§C.2a) and **not recommended**:
  - no request-processing architecture exists to support it;
  - the contract would have to misstate the body;
  - shape-invalid bodies carry no guess at a 256-bit code;
  - it would add an unvalidated path to a `secret` operation.
- **The narrower rule is adopted.**
  - Counted: only requests that pass authentication, CSRF, the rate limit and ordinary validation, reach the start function, find the account unconfirmed and unlocked, and carry a string of 0–64 characters that is not the stored code.
  - Missing, non-string and overlong values, extra properties and invalid JSON get the existing 400 `malformed_request` or 422 `validation_failed`. They are not counted or audited, and no transaction begins.
  - The empty string and non-hex strings of up to 64 characters pass the schema and are counted, because the schema has no `pattern` or `minLength`.
- **No new limit, counter, duration or lifetime.** Only the D22 values are used.
- **Unchanged:** U-4, U-5, U-10 and U-11.

| r3 section | Change |
| --- | --- |
| §C.2 | Schema description rewritten; "no `pattern` and no `minLength`"; r2's mapping statement withdrawn with the reason; responses gain 400 `malformed_request` and 422 `validation_failed`, and the `enrolment_code_invalid` row is narrowed; 409 noted as the generic `Conflict`; explicit check order inside the start function (session, ciphertext, confirmed, lock, code) |
| §C.2a (new) | The question; the rejected option and why; the recommended rule; the processing order (authentication and CSRF, rate limit, ordinary validation, then the function), stated as a Prompt 07 requirement and not as existing policy; a table of every category (counter, audit, HTTP and code, transaction, disclosure) |
| §C.4 | Replay after confirmation corrected from 422 to 409 |
| §C.5 | Table scoped to schema-valid requests; the "missing or not a string" row withdrawn; an empty-string row added; "body rejected by ordinary request handling" added to the cases outside the table; confirmed is checked before the lock |
| §C.7 | Safe errors: validation responses depend only on the request |
| §D.4 #5 | `platform.totp_enrolment_failed` event narrowed; never written for rejected bodies |
| §D.7 | Requests rejected before the function begin no transaction and write nothing |
| §D.8 | `platform.totp_enrolment_failed`: written only by the start function; no key records the submitted value |
| §F.3 | New step 0 for the transaction owner: authentication, CSRF, rate limit and validation happen before any transaction |
| §F.7 | Item 12 adds the empty and malformed counted cases and confirmed-before-lock. **New item 14:** a full HTTP validation-path integration test for every §C.2a category, with the counter and audit checked from a separate transaction (proposed only; nothing created or run) |
| §G.1 | C1 and C5 "Must change" text updated. **Dispositions unchanged** |
| §G.2 | `enrolment_code_invalid` definition narrowed; `malformed_request` added to the reused codes |
| §G.3 | Item 5 check order; `check-contract.mjs` also asserts no `minLength` |
| §G.4 | Enrolment-code row: only schema-valid guesses are counted |
| §G.5 | pgTAP: empty string, confirmed before lock. Prompt 07: §F.7 item 14 |

## 3. Finding 2: `security.action_refused` recipients

**Ambiguity.** r2 §E.2 and §F.7 item 3 sent the notification to "active admin-equivalent users other than the actor", without saying whether an admin-equivalent **target** is included. The suspension-request target, by contrast, is excluded explicitly.

**Source evidence.**

- v16 §11.17 says "the other admin-equivalent users are notified". Read literally, that includes an admin-equivalent target, but the sentence does not consider the target.
- D-6 requires audit only.
- The naming proposal's rule is not approved.
- **Conclusion:** the sources do not settle it.

**Decision taken in r3.**

- The r2 rule is kept and labelled as a **proposal only**, and the question is recorded as **U-17**.
- §E.2a analyses six cases:
  1. against another admin-equivalent user;
  2. a restricted target;
  3. an actor restricted for the target;
  4. a recovery or privileged-action target;
  5. no identifiable target;
  6. company-wide or role-wide operations.
- It defines "target", states the facts that hold under every option (fixed title, empty body, the audit row names the target, the no-recipient edge case), and gives Options A, B and C with their implications.
- **Recommendation: B (exclude the target), not approved.**
- Tests assert only what holds under every option. The target-inclusion test waits for U-17.
- **The suspension-target exclusion is restated as unconditional.** Any U-17 answer leaves it intact.

| r3 section | Change |
| --- | --- |
| Header | Revision r3, the two findings, the U-17 count, the `[r3]` marker, `AUTHENTICATION.md` added to the sources |
| §E.2 row 5 | Recipients: target inclusion open (U-17); r2 rule is a proposal; suspension exclusion applies regardless |
| §E.2 (suspension paragraph) | Exclusion stated as unconditional; today no §F.2 function concerns a suspension request |
| §E.2a (new) | Source table; conclusion; target definition; case table; common facts; Options A, B and C; recommendation B (not approved); test rule |
| §F.1 | Pointer to §E.2a and U-17 |
| §F.7 item 3 | Split into assertions common to every option and an explicit "pending U-17" part |
| §G.1 | F1 and F2 "Remaining conditions" gain U-17. **Dispositions unchanged** |
| §G.4 | Notifications row: suspension exclusion unconditional; U-17 risk noted |
| §G.5 | Recipient tests limited to the common assertions |
| §G.7 | References: `AUTHENTICATION.md`, `TOOLING.md`, `malformed_request`, `validation_failed` |
| §G.8 | "U-17 ☐ (added in r3)" added to the unanswered list; the Codex-review line now says r3. **Decision rows unchanged and empty** |
| §G.9 | **U-17 added.** U-1 to U-16 rows unchanged |

**Other edits:** the §G.1 intro now says "no C2 in any revision". The §G.1 footnote now reads "a clarification added in r2 or r3 that does not change the substance of what is recommended".

## 4. New unresolved question

- **U-17:** does an admin-equivalent target of a refusal receive `security.action_refused`?
  - Options: A (include), B (exclude the target or targets) or C (exclude only for `restricted_actor`).
  - Owner choice. Recommendation: B, not approved.
  - The suspension-target exclusion is unaffected.

No other question was added. U-1 to U-16 are unchanged in wording, meaning and status. A mechanical comparison found each §G.9 row identical to r2.

## 5. Deliberately unchanged

- All 29 decision IDs and their recommended dispositions: Approve 19, Approve with amendments 8, Defer 1 (A9), Unresolved 1 (B7).
- The empty owner checklist, and implementation authorized: NO for every decision.
- Parts A and B, §C.1, §C.3, §C.6, §D.1–§D.3, §D.5, §D.6, §E.1, §E.3, §F.2, §F.4–§F.6, §G.6.
- U-2 and U-3 (source conflicts), U-4 (session revocation), U-5 (confirm-step failures), U-7, U-9, U-10, U-12, U-13 to U-16: unchanged and unresolved.
- No enrolment-code lifetime, attempt limit, counter, duration or rate-limit number was introduced.
- No notification type, outbox kind, audit name, permission code or Problem code was added. `malformed_request` already exists in `ERRORS.md`.
- Every restriction on migration 00009 is unchanged.

## 6. Checks run (read-only)

- §G.1 lists the 29 IDs, each exactly once. Its dispositions equal r2's and equal §G.8, and the tally is 19, 8, 1 and 1, total 29.
- All 29 §G.1 rows end in NO. No §G.8 decision row is filled. The §G.8 table rows are byte-identical to r2.
- U-1 to U-16 rows are byte-identical to r2. U-17 appears once in §G.9 and is cross-referenced in §E.2, §E.2a, §F.1, §F.7, §G.1, §G.4, §G.5 and §G.8.
- No remaining text promises that missing or non-string codes are counted, or that a replay after confirmation gets 422.
- No text states approval or authorizes implementation.

## 7. Integrity

- r1, r2 and the r2 changelog were not modified. Their SHA-256 values above were re-checked after r3 was written.
- Only two files were created: the r3 proposal and this changelog.
- No migration, SQL, database test, OpenAPI file, error catalogue, generated client, Go, frontend, test, script, CI or design file was changed. `AGENTS.md` was not changed.
- No Git operation that changes state was run (no commit, stage, push, fetch, pull, merge, rebase, stash, reset or branch switch), and nothing was deployed or migrated.
