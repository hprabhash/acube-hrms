# Changelog: Stage D and E8–E10 consolidated proposal, r3 to r4

- **Date:** 2026-12-09.
- **r4:** `.project/security/PROMPT06_STAGE_D_E8_E10_CONSOLIDATED_PROPOSAL_R4.md`. It started as a byte copy of r3, and only the sections below were edited. SHA-256 at the time of writing: `6e2a717a23fa4cc7b2dfab76c534f30bdd6e4b2a94021ce08be16529cd69feb6`.
- **Unchanged parents** (checksums recorded before r4 and re-checked afterwards):

  | File | SHA-256 |
  | --- | --- |
  | r3 | `c1303f1d5a938bfa35b10331883da67e1b910c11b3187cbe2dd727238219d1fe` |
  | r3 changelog | `84b51f9b32e5dbe871624c7527f86000af9bf36425fbbf72b26f802ebd26ac51` |
  | r2 | `c2fcb79c58c7cc837a7d30e73b03a39dfde629b1718361c98f7a92544b90425e` |
  | r2 changelog | `ecde3fe8cfc3ef00830e4c92e8c210b391e93a76fbe113ce0404573b447f3dfb` |
  | r1 | `26dfd39e8b7c961929f41e5a3903aa17c5e1ce35233ed405a24f21d7a27e0a50` |

- **Status:** documentation only.
  - **No owner decision was made.**
  - **No implementation authorization was added.**
  - The §G.8 checklist is empty, and every decision says implementation authorized: NO.
  - Migration 00009 is not started.

## 1. Source of the findings

The findings come from the owner's r4 prompt of 2026-12-09, which consolidates two read-only reviews of r3. One of them is the review in this session, whose identifiers are given in brackets below. The other review report is not in the repository; its findings are used only as the prompt states them.

| Finding (prompt ID) | Severity given | From the earlier review in this session | Addressed in |
| --- | --- | --- | --- |
| H-01 Containment target notification and visibility | High | M-02 (rated Medium there) | §E.2 row 1, §E.2a note, **§E.2b (new)**, §G.4, §G.5, §F.7 item 15, §G.8, **§G.9 U-18** |
| M-01 E10 validation layer not selected | Medium | M-01 | §C.2a requirements, §F.7 item 14, §G.5, §G.6 prerequisite 1 |
| M-02 Duplicate JSON properties | Medium | Part of M-01 | §C.2a requirement 8 and row 2c, §F.7 item 14.5a, §G.6 prerequisite 2 |
| M-03 Locked-request audit growth | Medium | L-05 | §C.2a "Rate limit: no effective bound yet", §G.4, §G.6 prerequisite 4 |
| M-04 `22023` mapped to 422 | Medium | L-03 | §C.2, §C.2 check order, §C.5, §F.3, §F.7 item 16, §G.6 prerequisite 7 |
| M-05 pgTAP cannot prove actor data flow | Medium | L-07 | §D.6 item 3, §G.3 item 1, §G.5, §G.6 prerequisite 9 |
| L-01 00008 TOTP behaviour described too broadly | Low | L-01 | §C.1 (new table), §C.4 |
| L-02 "Principle (approved)" | Low | L-02 | §F.1 heading and text |
| L-04 CSRF failure response undefined | Low | L-04 | §C.2a row 1b, §G.6 prerequisite 3 |
| L-06 Refusal record growth | Low | L-06 | §F.1, §G.6 prerequisite 5 |
| L-08 Acceptance-time actor | — | L-08 | **No change.** U-12 stays open |
| L-09 F2 versus deferred A9 | — | L-09 | §F.2 |
| L-10 `Idempotency-Key` and `If-Match` order | Medium | L-10 | §A.8, §G.6 prerequisite 6 |
| L-11, L-12 Evidence limits; employee-to-user lookup | — | L-11 (part), L-12 | §C.2a, §G.6 "Evidence limits", §B.4 |
| L-13 Unavailable issues | — | — | Nothing invented (§5) |

## 2. Sources inspected for r4

| Source | Finding used |
| --- | --- |
| r3 and the r3 changelog | Read in full; the baseline |
| v16 `docs/security/TENANT_CONTEXT_DESIGN.md` | §11.13 `account_action_requests` and digest re-check; §11.16 digest fields (`locked_until`); §11.17 containment, "admins are notified", pending clearance blocks containment, suspension-only target exclusion; P22 (repointing `employees.user_id` must fail). **The prompt's path `.project/security/TENANT_CONTEXT_DESIGN.md` does not exist**; the frozen v16 file is at `docs/security/` |
| `openapi/openapi.yaml` | `x-acube-rate-limit-policies`: all seven policies are `pending-owner-approval` with no numbers. `IdempotencyKey`: bound to "same key and body", with no headers. `listAuditEvents`: `audit.view`, scope `all`, filters `entityId` and `actorUserId`. **No account-action request operation exists.** No operation declares 400 |
| `docs/api/README.md`, `AUTHENTICATION.md`, `ERRORS.md`, `TOOLING.md` | No handler exists. CSRF has no failure code. `internal_error` (500), `malformed_request` (400) and `validation_failed` (422) exist. `oapi-codegen` is proof only |
| `docs/testing/TEST_STRATEGY.md` | "There are no automated tests yet … no Go backend". The HTTP layer covers middleware and validation |
| 00008 | `platform_start_totp_enrolment` refuses confirmed, missing and mismatched codes in one condition with `false`, and resets counters on success; no lock check, counting, failure audit or binding. `audit.view` is tenant, `admin_assignable`, non-sensitive. Writer grants and `audit_actor` as in r3 |
| `PROMPT06_DECISION_STATUS.md` | A4 (shared counters) and A5 (trusted proxy) approve rules, not numbers. P3 and P4 are pending |
| `check-audit-actions.mjs`, `16_audit_events.sql`, `CANDIDATE_R1_APPROVAL.md` | Not re-read in full for r4. No r4 change touches audit name lists or screen status. Their r3 findings stand |

## 3. Changes by section

| r4 section | Change | Finding |
| --- | --- | --- |
| Header | r4 identity; r3 parent; parents unchanged; findings list; U-1 to U-18; `[r4]` marker; extra sources | All |
| §A.8 | New block: undecided `Idempotency-Key` and `If-Match` order, binding, stored-result replay and duplicate-free side effects. Prerequisite, related to U-8; U-8 unchanged | L-10 |
| §B.4 | Employee-to-user lookup inside the same transaction through the bound tenant; 404 for another company or no account; the function still re-checks; P22 link immutability cited; not observed behaviour | L-12 |
| §C.1 | New table separating what 00008 does today from what is proposed | L-01 |
| §C.2 | Ciphertext `22023` is a server invariant failure: 500 `internal_error`. The check-order step notes the mapping | M-04 |
| §C.2a | Processing-order steps 2 and 3 annotated. **New validation-boundary requirements 1–10:** JSON object; exactly one property; missing, non-string, overlong and extra rejected; **duplicates rejected**; one canonical parse; no schema failure reaches the database. No framework chosen; generated types are not evidence. **New rate-limit block:** no effective bound today (P3 pending); prerequisite before E10. New row 2c (duplicates). Row 1b: a CSRF response is a prerequisite | M-01, M-02, M-03, L-04, L-11 |
| §C.4 | r3's "also the existing 00008 behaviour" claim corrected | L-01 |
| §C.5 | Ciphertext row: 500 `internal_error` | M-04 |
| §D.6 item 3 | pgTAP data-flow claim withdrawn. Now database tests (grants, policies, constraints, observed actor, a call-site catalogue) **plus** targeted source review or a static check. U-7 unchanged | M-05 |
| §E.2 row 1 | `security.approval_requested`: target inclusion for account-action and containment requests is open (U-18); the rule is a proposal | H-01 |
| §E.2a | Note: U-17 does not resolve U-18 | H-01 |
| **§E.2b (new)** | U-18 analysis: question; source table (verified, proposal, absence); what is not verifiable; channel table (notification, listing, detail, audit, post-execution); hostile-target scenario (inference); legitimate-target trade-off; edge case with no eligible approver; Options A–D; **recommendation only, not approved: B, fallback C**; affected sections, functions, notifications and tests; U-17 and the suspension exclusion unchanged | H-01 |
| §F.1 | Heading changed from "(approved)" to "owner-confirmed in part; the rest is proposal", with an explicit split. New paragraph on refusal-record growth: no new limit; P4 values and monitoring are a prerequisite; no exploit claimed | L-02, L-06 |
| §F.2 | F2's grant-request and account-action functions are database design dependencies only; no authorization; A9 stays Defer; 04-04 not ready | L-09 |
| §F.3 | `22023` row: per-operation mapping (422 only for the listed client-attributable conditions; otherwise 500). Unknown SQLSTATE gives 500 | M-04 |
| §F.7 | Item 14.5a (non-object, duplicates, both orders); 14.13 (real stack, not generated types); **new item 15** (U-18 common assertions; the rest pending); **new item 16** (SQLSTATE mapping) | M-01, M-02, H-01, M-04 |
| §G.3 item 1 | Call-site catalogue for source review | M-05 |
| §G.4 | New rows: containment visibility (U-18); validation boundary and rate limit | H-01, M-01, M-03 |
| §G.5 | U-18 common assertions; §D.6 split verification; HTTP non-object and duplicate cases; SQLSTATE tests | H-01, M-01, M-02, M-04, M-05 |
| §G.6 | New "Prompt 07 prerequisites recorded by r4" (1–9) and "Evidence limits", after the existing numbered list. Existing items 1–11 unchanged | All Medium and L-04, L-06, L-10, L-11, L-12 |
| §G.7 | References: rate-limit policies, `IdempotencyKey`, `listAuditEvents`, `TEST_STRATEGY.md`, v16 §11.13, §11.16 and §11.17 | — |
| §G.8 | "U-18 ☐ (added in r4)"; Codex-review line now names r4. **Decision rows unchanged and empty** | — |
| §G.9 | **U-18 added** after U-17. U-1 to U-17 rows byte-identical to r3 | H-01 |

**Deliberately unchanged:**

- Parts A (except §A.8) and B (except §B.4).
- §C.3, §C.6, §C.7, §D.1–§D.5, §D.7, §D.8, §E.1, §E.3, §F.4–§F.6, §G.1, §G.1a and §G.2.
- All 29 dispositions.

## 4. U-18

- **Question:** what the target of a pending containment request may see. Seven points:
  1. `security.approval_requested`;
  2. listing;
  3. detail retrieval;
  4. tenant audit, including `audit.view`;
  5. whether the three actions differ;
  6. the case where the target is the only other admin;
  7. hostile versus legitimate targets.
- **Status:** open owner question. The recommendation (B, applied the same way to all three actions; fallback C) is explicitly **not approved**.
- **Unchanged:**
  - no permission code, notification type, audit name, audit-visibility rule or listing permission is changed;
  - v16 is not modified;
  - U-17 is kept separate and does not resolve U-18;
  - the unconditional suspension-request target exclusion is untouched.

## 5. Findings left unresolved, and why

- **L-08 / U-12** (acceptance-time actor): an owner decision; not closed.
- **L-10:** the idempotency order is recorded as a Prompt 07 prerequisite, not decided. U-8 stays open.
- **M-03:** no rate-limit number exists in any approved source, so none is claimed. The gap is a prerequisite (P3).
- **L-04:** no CSRF status or code is invented.
- **M-01 and M-02:** no validation library and no duplicate-property status code is chosen.
- **L-13:** no finding was invented to fill gaps in the numbering. From the earlier review in this session, these were not in the r4 prompt and are left unchanged; they can be raised again if wanted:
  - L-11's generator notes on the `RoleChangeResult` discriminator and the two version mechanisms;
  - L-13's §G.5 `minLength` wording and the §D.8 timestamp type;
  - I-01 to I-06.

## 6. Consistency checks run (read-only)

| # | Check | Result |
| --- | --- | --- |
| 1 | r1, r2, r3 and both earlier changelogs unchanged | Checksums match (§0) |
| 2 | 29 decision IDs in §G.1, in order, each once | Verified; the rows are byte-identical to r3 |
| 3 | Tally: Approve 19, Approve with amendments 8, Defer 1 (A9), Unresolved 1 (B7) | §G.1a byte-identical to r3 |
| 4 | §G.8 decision rows empty | Byte-identical to r3; all ☐ blank |
| 5 | 29 rows end in implementation authorized NO | Verified |
| 6 | U-1 to U-17 rows | Byte-identical to r3 |
| 7 | U-18 appears once in §G.9, distinct from U-17, and cross-referenced | Verified |
| 8 | No approval wording | No "(approved)", "authorized: YES" or "may begin" |
| 9 | "Migration 00009 is not started" is kept, and no `00009` file exists | Verified |
| 10 | Every line removed from r3 is an intended edit | 22 lines removed, each a section listed in §3 |
| 11 | Working tree | Only the two new files added; see the final report |

## 7. Integrity

- **Only two files were created:** the r4 proposal and this changelog.
- **Nothing else was modified:** no other file, including v16, OpenAPI, migrations, tests, scripts, CI, design files or `AGENTS.md`.
- **No commands that change anything were run:** no database command, test, formatter, generator or build, and no Git operation that changes state.
