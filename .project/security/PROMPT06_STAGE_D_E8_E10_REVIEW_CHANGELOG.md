# Review changelog: Stage D and E8–E10 consolidated proposal, r1 to r2

- **Date:** 2026-12-08.
- **r1 (unchanged):** `.project/security/PROMPT06_STAGE_D_E8_E10_CONSOLIDATED_PROPOSAL.md`. SHA-256 `26dfd39e8b7c961929f41e5a3903aa17c5e1ce35233ed405a24f21d7a27e0a50`, recorded before revision and verified after.
- **r2:** `.project/security/PROMPT06_STAGE_D_E8_E10_CONSOLIDATED_PROPOSAL_REVISED.md`.
- **Input:** the review dispositions and amendments in the owner's revision prompt of 2026-12-08.
- **Status:** documentation only. **No decision is approved, and no implementation is authorized.** The owner checklist in r2 §G.8 is empty.

## 1. Sources re-inspected for this revision

| Source | What was checked | Finding used in r2 |
| --- | --- | --- |
| r1 | Whole document | Structure kept; every section revised in place |
| Naming proposal | §2.1–§4 | Lists unchanged. `user.invitation_revoked` was defined as "revoked by a re-issue", so D1 widens it |
| v16 | §6 admin table, §11.5–§11.17, mailer text in §11.6, §11.11 audit wording, §11.13 action enum | Approver rules; the A8 trigger-invalidation path; the one-open-invitation index (§11.10); **conflict U-2**; mailer functions named without semantics (U-1) |
| Decision status | A3 (D22), P2 | D22 values confirmed: 3 two-step attempts, 15-minute lock |
| 00008 | Outbox table; platform session, sign-in failure, OTP failure, start and confirm enrolment, two-step functions; audit writers and grants; actor constraint; `ACB*` codes | Outbox has only `sent_at`. Enrolment counters shared with two-step, whose phases never overlap. Start and confirm do not check the lock. Writers have no runtime grant. Unauthenticated actor is `'unauthenticated'`. `ACB06` means stale |
| 00004 | `invitations` | No partial unique index on open invitations yet |
| `docs/api/ERRORS.md`, `README.md` | Status-code table, 404 rule, `If-Match` convention | Reuse `two_step_locked`; overlap with `self_approval` and `step_not_pending`; 428 says PATCH only (U-8); `Retry-After` (U-11) |
| `check-audit-actions.mjs`, `db/tests/16_audit_events.sql` | Database-only set; exact-list assertions | Exact-list and separation requirements extended in §D.6 |
| `CANDIDATE_R1_APPROVAL.md` | §3.3, §4 | Screens stay design-reference only; 04-04 also blocked by A9 |
| Contract | `UserRef`, `PersonRef`, the nullable `oneOf` convention, `Notification` nullability | Used for A5 nullability; `RoleRef` extracted |
| `apps/` | Go code | None exists. The transaction-owner rules are Prompt 07 requirements (G.6 item 10) |

## 2. Changes by section

| r2 section | Change | Reason | Disposition / question |
| --- | --- | --- | --- |
| Header | Revision r2; "for final owner review"; implementation authorized NO; source list expanded; pointer to U-register | Review: documentation-only, nothing approved | — |
| §0 | Added D22 values as confirmed input; added "no new counter or duration", "no outbox claim schema"; explicit no-authorization paragraph | C5; B7; prompt restrictions | — |
| §A.1 | Added rows: trigger invalidation (§11.7, §11.12 H); `ACB06` maps to 412 | Needed for A8 and A5 | — |
| §A.2 | A1-a approved in principle; A1-b withdrawn; "changed pair" defined | A1 disposition | A1 Approve |
| §A.3 | Enforced in PostgreSQL, and re-checked at approval (v16 §11.9) | A2; A4 database rule | A2 Approve |
| §A.4 | Mixed case stated as approved: one request; old set in force | A3 | A3 Approve |
| §A.5 | A4-1 (database enforces; `resourceCheck` not a boundary); A4-2 (reject needs approver eligibility); A4-3 (cancel requester-only via `ACB04`); A4-4 (lock order: company, request, role); A4-5 (concurrent-decision table); A9 deferred, and 04-04 not implementation-ready | A4, A9 | A4 Approve with amendments; A9 Defer; **U-9** |
| §A.6 | Nullability convention from the contract; `additionalProperties: false` on bodies; `RoleRef` extracted; ETag and If-Match exact format and parsing; `maxItems` 200 → 54 with a static check; `RoleChangeResult` as `oneOf`; `decidedBy` and `decidedAt` for invalidated; rejection-reason rules (validation, visibility, prohibition, audit); responses updated (409 `request_invalidated` on all decisions) | A5, A6, rejection-reason amendment | A5 Approve with amendments; A6 Approve; **U-6** |
| §A.6a (new) | The 3 Problem codes defined once; notes on `step_not_pending`, `self_approval`, and the 428 and `If-Match` wording | A7 | A7 Approve; **U-8** |
| §A.7 | Details moved to §D.8; refusal list includes D-12 and approver rules | Detail contract; F1 and F2 | — |
| §A.8 | Caller-version mismatch gives 412 with no write; an already-invalidated request gives 409 with no write; the safety net commits `invalidated` and gives 409 `request_invalidated`, stating the request is invalidated | A8 | A8 Approve; **U-10** |
| §B.1 | One-open-invitation index absent in 00004 and 00008; `acube_app` cannot read `token_hash` | Source verification | — |
| §B.2 | B1-a approved; B1-b and B1-c withdrawn | B1 | B1 Approve |
| §B.3 | B2-1 database check order (tenant, permission, branch scope as 404, not self, dominance, bootstrap, state); B2-2 no enumeration; responses split `forbidden` and `RefusalProblem`; 404 includes out of scope | B2 | B2 Approve with amendments |
| §B.4 (new) | Function resolves and locks internally; no token, invitation ID or actor; revokes every open invitation | B3 | B3 Approve |
| §B.5 | State table: `cause = admin_revoke`; B5 and B6 stated as approved | B5, B6 | B5 Approve; B6 Approve |
| §B.6 | **r1's deletion of `sent_at IS NULL` outbox rows withdrawn.** Mailer race explained; four-state requirements; protocol needs listed as undecided schema and function decisions; residual stated (dead link may still arrive; no recall promised) | B7: no claim or lease state in 00008 | **B7 Unresolved; U-1** |
| §B.8 | Fixed `cause` (`reissue`, `admin_revoke`); compatibility rule (a missing `cause` means `reissue`; no rows exist yet) | D1 | D1 Approve with amendments |
| §C.1 | Added `platform_otp_failure` semantics, sign-in counter separation, missing lock checks, no session binding | C5 validation | — |
| §C.2 | `pattern` removed; `maxLength 64`; every validation failure gives 422 `enrolment_code_invalid` and is still counted; 429 uses existing `two_step_locked`; typed platform result; bad ciphertext raises `22023` | C1 generic-error requirement | C1 Approve; **U-10, U-11** |
| §C.3 | C3-b withdrawn; residual risk stated | C3 | C3 Approve |
| §C.4 | Binding column; same-session confirm; restart replaces; cleared at confirm | C4 | C4 Approve |
| §C.5 | Full increment, reset, locked, correct, missing and malformed table; confirm checks the lock; two-step interaction shown safe from code; **session revocation removed** with reasons; recovery from interrupted, abandoned and locked enrolment | C5 | C5 Approve with amendments; **U-4, U-5** |
| §C.6 | Approved; details moved to §D.8 | C6 | C6 Approve |
| §C.7 | `no-store` also on the confirm response (recovery codes); header component named; logging test | C7 | C7 Approve |
| §D intro | **Actor key U, S, P, N defined**; append-only stated | D1 amendments | **U-12** |
| §D.1 | **Correction:** the 4 unauthenticated names have actor `unauthenticated` (N), not `system` (r1 error; 00008 constraint `audit_events_unauthenticated_actions`); `audit_actor` policy cited; test 16 cited | Source verification | — |
| §D.3 | Actors refined (`role_change.invalidated` U or S; `role_grant.invalidated` S at acceptance); #23 states both causes | D1 | — |
| §D.4 | Platform rows exclude tenant user IDs and emails; **U-2 and U-3 recorded** (v16 §11.11 both-log wording) | Source conflict found | **U-2, U-3** |
| §D.5 | Atomic pairs listed; static and pgTAP separation checks | D1 amendments | — |
| §D.6 | **Correction of the blanket statement** that every `app.write_audit` caller passes `app.current_user_id()`: now per actor type. No runtime grant on writers (00008). No actor parameter test. Actor-type-per-name test. Exact lists | D1 amendment | **U-7** |
| §D.7 | Refusal commit by the transaction owner; closed list of other committed results; exceptions and conflicts roll back | F3 | — |
| §D.8 (new) | **Audit-detail contract:** exact keys, types, nullability and enums for all 40 tenant, 5 platform and widened events; allowed metadata versus prohibited personal data and secrets; "no data values" reconciled; free text only for rejection reasons | Data-minimization amendment | **U-6, U-7, U-15, U-16** |
| §E.1 | Row creation, delivery and seeing distinguished; destinations re-check authorization | Part E amendment | — |
| §E.2 | Unchanged list; 04-04 link noted as not implementation-ready | A9 | — |
| §E.3 | #1: no outbox removal until U-1; #6 no token, content undefined; password reset kept unresolved | E1; B7 | E1 Approve; **U-13, U-14** |
| §F.2 | Exhaustive function list per class; F1 and F2 scope-limited; B4 tied to F1; v16 Prompt 07 functions excluded until proposed | F1, F2 | F1 and F2 Approve with amendments; B4 Approve |
| §F.3 | Outcome values and field rules; function and outcome table; SQLSTATE mapping (00008 codes only); transaction-owner switch; closed list of committed non-2xx results | F3 | F3 Approve with amendments; **U-10** |
| §F.6 | F4 and F5 approved; disclosure limits stated | F4, F5 | F4 Approve; F5 Approve |
| §F.7 | Added the API integration test (403, then a separate transaction sees the refusal rows and no business change), commit-switch tests, E10 and A8 commit tests | F3 | — |
| §G.1 | Rewritten: 29 IDs, each with disposition, accepted, must change, conditions, implementation NO | Register requirement | — |
| §G.1a (new) | Tally: 19 Approve, 8 Approve with amendments, 1 Defer, 1 Unresolved | Consistency | — |
| §G.2 | Single Problem-code table (7 new, each defined once); reused codes; withdrawn alternatives removed | A7; consistency | — |
| §G.3 | Outbox deletion removed; no D-7; open-invitation index added; enrolment changes without a lifetime | B7, A1, B1, C3 | — |
| §G.4 | Added the outbox residual, committed-result control, audit-data rows | B7, F3, D.8 | — |
| §G.5, §G.6 | Tests extended; A9 dependency and Go-code absence added | A9; source check | — |
| §G.8 (new) | Owner checklist, not pre-filled | Register requirement | — |
| §G.9 (new) | Unresolved register U-1 to U-16 | Register requirement | — |

## 3. Unresolved questions

U-1 to U-16, as in r2 §G.9:

- **U-1:** outbox claim and lease protocol.
- **U-2:** v16 §11.11 both-log content.
- **U-3:** missing second-admin platform names.
- **U-4:** session revocation at enrolment lockout.
- **U-5:** confirm-step OTP failures.
- **U-6:** rejection reason format.
- **U-7:** database-side detail and actor enforcement.
- **U-8:** overlap with `step_not_pending` and `self_approval`, and the If-Match wording.
- **U-9:** stricter reject eligibility.
- **U-10:** committing non-refusal typed results.
- **U-11:** `Retry-After` on the enrolment lock.
- **U-12:** actor for acceptance-time events.
- **U-13:** `first_admin_notice` content.
- **U-14:** password-reset outbox kind.
- **U-15:** `clearance.invalidated` causes.
- **U-16:** `account_action.rejected` reason.

## 4. Items still needing explicit owner approval

- **Every one of the 29 decisions**, through r2 §G.8. The review's dispositions are recommendations until the owner signs.
- **Every U-question.**
- **The confirmation** that approval does not authorize 00009, contract changes or Prompt 07.
- **Whether to request a read-only Codex review of r2** (AGENTS.md). It has not been requested.

## 5. Items that cannot be resolved from approved source material

| Item | Missing or conflicting evidence |
| --- | --- |
| B7 / U-1 | 00008 `app.auth_email_outbox` has no claim, lease, delivery state or source reference. v16 §11.6 names `mailer_claim_next()` and `mailer_mark_sent(id)` only |
| U-2 | v16 §11.11 ("audited in both logs. Each entry records the company, requester, recipient …") conflicts with the naming proposal §2.3 and the review rule that platform events carry no tenant user |
| U-3 | v16 §11.11 implies platform-log events that have no name in the naming proposal |
| U-5 | No specification of API behaviour on a failed enrolment confirmation; no Go code exists |
| U-13 | v16 §11.10 names the first-admin notice but defines no content |
| U-14 | No approved outbox kind for password reset |
| U-15 | The naming proposal's cause list and the v16 reviewer note ("direct disable invalidates") differ |
| §F.3 transaction owner | No Go code exists to verify against; stated as a Prompt 07 requirement |

## 6. Source conflicts found

1. **U-2:** v16 §11.11 both-log audit content versus the no-tenant-user rule for platform events.
2. **r1 error, corrected in r2:** r1 §D.1 gave actor "system" to the 4 unauthenticated events. 00008 sets `actor_type = 'unauthenticated'`.
3. **Prompt rule versus 00008 practice:** the review says a U actor must come from the bound session, but acceptance-time events authenticate the invitee from the token (U-12).
4. **U-11:** r1 said no `Retry-After` on the lock; `docs/api/ERRORS.md` says 429 lockouts point to `Retry-After`.
5. **U-8:** `docs/api/ERRORS.md` and `README.md` tie `If-Match` and 428 to `PATCH`; `requestRoleChange` is a `POST` with `If-Match`.
6. **U-9:** the review's reject eligibility is stricter than the v16 §11.7 analogy that §11.12 B points to. This is a choice, not a contradiction, but it needs confirmation.
7. **U-10:** the review allows a committed typed result only for refusals; A8 and C6, as approved, need three more.
