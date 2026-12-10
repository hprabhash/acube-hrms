# Prompt 06 Stage D and E8–E10 — owner review package

- **Date:** 2026-12-09.
- **What this is:** a plain-English guide to the proposal r5, written to help the owner review it. It explains; it does not add, remove or change any proposal content.
- **Authoritative document:** `.project/security/PROMPT06_STAGE_D_E8_E10_CONSOLIDATED_PROPOSAL_R5.md` ("r5"). **If this package and r5 ever disagree, r5 governs.** Section references such as "§E.2b" are to r5.
- **Companion records:** `.project/security/PROMPT06_STAGE_D_E8_E10_R5_CHANGELOG.md` and `.project/security/PROMPT06_STAGE_D_E8_E10_CODEX_REVIEW_LOG.md`.
- **Status:** nothing in r5 or in this package is approved. Every decision is unanswered. **Implementation authorized: NO** for all 29 decisions. Migration 00009 is not started. Prompt 07 is not authorized.

---

## 1. What you are and are not authorizing

**Reading or reviewing this package authorizes nothing.** Only an explicit written instruction from you does.

| If you… | You authorize… | You do **not** authorize… |
| --- | --- | --- |
| Read this package or r5 | Nothing | Anything |
| Mark a decision "Approve" or "Approve with amendments" in the r5 §G.8 checklist | That decision as the agreed **design** | Implementation of it, migration 00009, contract (`openapi/`) changes, generated-client changes, or Prompt 07 work (r5 §G.8: "Approving a decision **does not authorize implementation**; implementation needs a separate explicit instruction.") |
| Answer an unresolved question (U-n) | That answer as an input to the design | Implementation |
| Mark a decision "Defer" or "Reject" | That the decision is not adopted now | — |
| Tick "approval of this proposal does not authorize migration 00009, contract changes or Prompt 07 work" | Confirmation of that boundary | — |

Further boundaries that stay in force whatever you decide:

- Frozen design v16 (`docs/security/TENANT_CONTEXT_DESIGN.md`) is not changed by r5.
- No lifetime, counter, rate-limit number, HR, attendance, leave, payroll, tax or statutory rule is introduced. Payroll stays blocked.
- A Codex review is a reviewer's opinion. It is **not** owner approval and did not tick anything.
- Silence is not approval.

---

## 2. How to read the dispositions

r5 gives each decision a **recommended** disposition. It takes effect only if you choose it in the §G.8 checklist.

| Disposition | Meaning in r5 |
| --- | --- |
| **Approve** | Adopt the design as described. Any "must change" text under an Approve row is a clarification added in r2 or r3 that does not change the substance |
| **Approve with amendments** | Adopt the design only with the listed changes to r1's version |
| **Defer** | Take it out of this proposal; it needs its own reviewed proposal later |
| **Unresolved** | No design can be recommended yet because a prerequisite question is open |
| **Implementation authorized: NO** | Applies to **every** decision regardless of disposition. Even an approved decision cannot be built until you give a separate explicit instruction |

Tally (r5 §G.1a): **19 Approve, 8 Approve with amendments, 1 Defer, 1 Unresolved = 29.** There is no decision C2 in any revision.

---

## 3. The 29 decisions

Each entry gives the ID, the recommended disposition, what it means in plain English, what changes versus r1, and what it still depends on. "Owner sign-off" means no open question blocks it; your decision is the only remaining condition.

### Part A — E8: editing an existing role

Background: you confirmed in principle that **existing** roles may be edited under authorization and approval controls. Creating new role definitions stays deferred (v16 D18, ADR-008).

**A1 — Approve.** Role editing reuses the existing permission `access.roles.assign`. The requester needs `use` on that permission to make a request at all, and `may_assign` for each permission pair they add or remove. Holding `may_assign` never implies `use`. *Change vs r1:* the alternative of a new permission `access.roles.edit` (A1-b) is withdrawn. *Depends on:* owner sign-off.

**A2 — Approve.** Only a requester whose assignment scope covers **all branches** may request a role edit, and PostgreSQL enforces this, not only the API. *Depends on:* owner sign-off.

**A3 — Approve.** A role edit is one all-or-nothing request. While it is pending, the role's old permission set stays in force. *Depends on:* owner sign-off.

**A4 — Approve with amendments.** The six role-change operations (request, list, get, approve, reject, cancel). *Amendments:* the database enforces every rule (A4-1); rejecting uses the same approver-eligibility rule as approving (A4-2); only the requester may cancel, enforced through `ACB04` (A4-3); a fixed lock order (A4-4); a table of concurrent-decision outcomes (A4-5); and `resourceCheck` in the contract is not treated as a security boundary. *Depends on:* **U-9** (whether the stricter reject rule is acceptable).

**A5 — Approve with amendments.** The request and response schemas. *Amendments:* a nullability convention; `additionalProperties: false` on request bodies; `maxItems` of 54 plus a static check; the ETag and `If-Match` format; `RoleChangeResult` as a `oneOf`; fields for invalidated decisions; and rules for rejection reasons. *Depends on:* **U-6** (rejection-reason format).

**A6 — Approve.** `Role.permissions` is returned as a list of `RolePermission {code, kind}`. This is recorded as a pre-release correction to the contract. *Depends on:* owner sign-off.

**A7 — Approve.** Three new problem codes: `no_change`, `already_decided` and `request_invalidated`, each with exactly one definition (§A.6a). *Depends on:* **U-8** (overlap with the existing `step_not_pending` and `self_approval` codes, and the 428 wording).

**A8 — Approve.** If, under the company lock, an approval finds the role's permission version has changed since the request was made, the request is invalidated instead of applied. The exact result is a committed `invalidated` outcome and HTTP 409 `request_invalidated`. A mismatch with the version the caller sent is HTTP 412, with nothing written. *Depends on:* **U-10** (whether this non-refusal result may be committed).

**A9 — Defer.** Approve, reject and cancel operations for **role-grant requests** are removed from this proposal and need a separate reviewed proposal. Until then screen 04-04 is **not implementation-ready**. *Depends on:* a separate proposal.

### Part B — E9: revoking an invitation

Background: you approved in principle revoking an invitation without re-sending it.

**B1 — Approve.** Revocation reuses `employees.invitations.create`, plus a dominance rule (the revoker must dominate the invitee) and a not-self rule. *Change vs r1:* alternatives B1-b and B1-c withdrawn. *Depends on:* owner sign-off.

**B2 — Approve with amendments.** The operation is `DELETE /employees/{employeeId}/invitation`, separate from sending an invitation. *Amendments:* a fixed database check order (B2-1); a caller who is not authorized learns nothing about invitation state (B2-2); an employee outside the caller's scope gives 404. *Depends on:* owner sign-off.

**B3 — Approve.** The database function is `admin_revoke_invitation(user_id uuid)`. It finds and locks the invitation itself; it takes no token, invitation ID or actor parameter; and it revokes every open invitation of that user. *Depends on:* the v16 §11.10 partial unique index on open invitations, which is a migration 00009 item.

**B4 — Approve (conditional on F1).** Dominance and not-self refusals during revocation are recorded as refusals (Part F). *Depends on:* **F1**.

**B5 — Approve.** Bootstrap invitations cannot be revoked through this operation; the answer is 409 `bootstrap_invitation`, and the v16 §11.10 or §11.11 path must be used instead. *Depends on:* owner sign-off.

**B6 — Approve.** Revoking an invitation does **not** automatically invalidate pending grant requests. *Depends on:* owner sign-off.

**B7 — Unresolved.** *Goal:* once an invitation is revoked, its email is not newly sent. r1's approach (deleting outbox rows where `sent_at IS NULL`) is withdrawn, and requirements for a four-state protocol are stated instead. No design can be recommended because the outbox in 00008 has no claim or lease state. *Depends on:* **U-1**. The residual risk while unresolved (r5 §G.4): an email already queued or claimed before revocation may still be delivered, but its link is dead because the token no longer matches. No recall of an email already handed off is promised.

### Part C — E10: first platform authenticator enrolment

Background: you confirmed that first platform authenticator setup must accept and validate a one-time enrolment code. D22 values (decision status A3) are used as given: 3 two-step code attempts and a 15-minute two-step lock.

**C1 — Approve.** The start-enrolment request requires a write-only field `enrolmentCode`, on the same operation and path. No `pattern` and no `minLength`. Every schema-valid but unusable code gets the same 422 `enrolment_code_invalid`. Bodies that fail ordinary validation get 400 `malformed_request` or 422 `validation_failed` and are **not** counted as attempts (§C.2a). The database returns a typed platform result. *Depends on:* **U-10** (committing the 422).

**C3 — Approve.** The enrolment code has **no lifetime**, as in v16. *Change vs r1:* alternative C3-b withdrawn. *Residual risk recorded:* an unused code stays valid until an operator reset or confirmation. *Depends on:* owner sign-off.

**C4 — Approve.** Enrolment is bound to the session that started it; confirmation must come from the same session; starting again replaces the binding. *Depends on:* owner sign-off.

**C5 — Approve with amendments.** The D22 limits apply to wrong enrolment codes: 3 attempts, then a 15-minute lock. *Amendments:* a full case table; the confirm step also checks the lock; session revocation at lockout removed from the recommendation; recovery paths for interrupted enrolment; only requests that reach the start function are counted, with every validation category stated (§C.2a). *Depends on:* **U-4**, **U-5**, **U-10**, **U-11**.

**C6 — Approve.** Failures write the platform audit event `platform.totp_enrolment_failed` (database-only, platform log). *Change:* exact details fixed in §D.8. *Depends on:* owner sign-off.

**C7 — Approve.** Responses carrying a secret send `Cache-Control: no-store`. *Change:* also on the confirm response (which carries recovery codes); no logging of request or response bodies; a logging test. *Depends on:* owner sign-off.

### Part D — Stage D audit catalogue

**D1 — Approve with amendments.** The existing audit name `user.invitation_revoked` is widened rather than adding a new one. *Amendments:* a fixed `cause` (`reissue` or `admin_revoke`); a compatibility rule; a correction to the actor rule (§D.6); a detail contract (§D.8). *Depends on:* **U-2**, **U-3**, **U-7**, **U-12**.

### Part E — Notifications and email outbox

**E1 — Approve.** The `first_admin_notice` email carries no token. *Depends on:* **U-13** (the notice's content).

### Part F — Refusal behaviour

Background: you confirmed that delegation refusals and restricted-actor refusals write a durable `user.action_refused` row and return a structured result.

**F1 — Approve with amendments.** Dominance refusals are recorded. *Amendment:* only in the functions listed in §F.2. *Depends on:* owner sign-off; **U-17** (who is notified).

**F2 — Approve with amendments.** Refusals under the approver rules are recorded. *Amendment:* only in the six decision functions in §F.2; v16 eligibility kept. *Depends on:* **U-9**; **U-17**. (r5 §F.2 notes F2 is a design dependency only; A9 stays deferred.)

**F3 — Approve with amendments.** A typed database result, `app.action_outcome`. *Amendments:* outcome and field rules; the list of functions that return it; exception mapping; a closed commit-or-roll-back switch in the transaction owner; an API integration test. *Depends on:* **U-10**.

**F4 — Approve.** A recorded refusal answers HTTP 403 with a `RefusalProblem` body and code `action_refused`. *Depends on:* owner sign-off.

**F5 — Approve.** The caller is shown a fixed `reason`. It never discloses the target or a permission; the generic `forbidden` stays generic. *Depends on:* owner sign-off.

---

## 4. The unresolved questions U-1 to U-18

None of these is answered. Each says why it is open (from r5 §G.9) and what you are asked to decide. Where r5 makes a recommendation it is stated as **recommendation only**.

| ID | Question | Why it is still open | Decision asked of you | Blocks |
| --- | --- | --- | --- | --- |
| U-1 | The outbox claim, lease and delivery-started protocol, and a link from outbox rows to their source | The 00008 outbox has only `sent_at`: no claim state, no invitation reference. v16 §11.6 names `mailer_claim_next()` and `mailer_mark_sent(id)` without semantics. A lease duration would be a new value | A schema and protocol decision (possibly via its own proposal) | B7; outbox writers (§G.3 item 7) |
| U-2 | What the platform log records for second-admin events | Source conflict: v16 §11.11 has both logs record requester and recipient; the naming proposal and review rule say platform rows record no tenant user | Which source wins | D1; §D.4, §D.8 |
| U-3 | Platform audit names for second-admin request, cancel, expiry, acceptance and void | v16 §11.11 implies both-log audit; the naming proposal has a platform name only for fulfilment. Adding names needs a decision | Whether to add names (no names are invented in r5) | D1; §D.4 |
| U-4 | Revoke the platform session when enrolment locks? | Removed from the recommendation (§C.5): small gain against an attacker who already has the password, and it destroys the C4 binding and forces a legitimate admin to restart. The 15-minute lock alone blocks guessing | Yes or no. If yes, the tests listed in §C.5 are needed | C5 |
| U-5 | Are wrong TOTP codes at enrolment **confirmation** counted? | The OTP is verified outside the database; 00008's confirm counts nothing; API behaviour is unspecified; no Go code exists | Yes or no, as a Prompt 07 requirement | C5 |
| U-6 | Rejection reason: free text (1–500 characters) or fixed codes? | No approved code catalogue; v16 has `reason text` | Choose one. A code list would need its own proposal | A5; §D.8; Part F; U-16 |
| U-7 | Enforce audit detail keys and actor types in the database (a validator or constraint), or by tests only? | Not specified in v16 or 00008 | Choose one | D1; §D.6, §D.8 |
| U-8 | Overlap of the new codes with `step_not_pending` and `self_approval`; and the 428 and `If-Match` wording that currently says PATCH only | `ERRORS.md` and `README.md` predate POST-with-`If-Match` | Whether to merge codes. Wording updates follow approval. Also related: the `Idempotency-Key` / `If-Match` order (Prompt 07 prerequisite 6) | A7, A5 |
| U-9 | May reject eligibility be stricter than v16 §11.7's grant rule? | v16 §11.12 B says only "as in 11.7"; the review asks for approver eligibility | Confirm or decline the stricter rule | A4 (A4-2), F2 |
| U-10 | May the non-refusal results `invalidated` (409), E10 `invalid_code` (422) and `locked` (429) be committed? | The earlier review approved committing only refusals; A8 and C6 need their rows to persist | Approve or decline. If declined (§F.3): A8's safety net is left to triggers and answers 409 without writing; E10 failures fall back to the separate-recorder pattern (`platform_record_two_step_failure`), whose weakness the naming proposal §4 notes | A8, C1, C5, F3 |
| U-11 | Send `Retry-After` on the enrolment-lock 429? | r1 said no; `ERRORS.md` says 429 lockouts "see `Retry-After`" | Confirm. **Recommendation only:** follow `ERRORS.md`, since the caller is already authenticated | C5 (see note below) |
| U-12 | The actor for events during invitation acceptance | The rule is that actor U comes from the bound session; acceptance has none. 00008 records `auth.invitation_accepted` with the invitee authenticated from the token | Confirm or reject this documented exception | D1; §D.6 |
| U-13 | Fixed content of `first_admin_notice` | v16 §11.10 names the notice but not its content | Provide or approve the content | E1 |
| U-14 | A password-reset outbox kind | Not in the approved list; none proposed | Whether one is wanted (needs its own decision) | §E.3; §G.6 item 4 |
| U-15 | Does a direct disable count as a `clearance.invalidated` cause? | The naming proposal lists check failure, recovery, suspension and credential change; the v16 reviewer table (v14 row) mentions "direct disable invalidates" | Confirm the cause list | §D.8 |
| U-16 | Format of the `account_action.rejected` reason | v16 §11.13 has `admin_reject_account_action(request_id, reason)`; same question as U-6 | Follows your U-6 answer | §D.8 |
| U-17 | Does the target of a refusal receive `security.action_refused` if they are admin-equivalent? A: include (r2 behaviour); B: exclude the target(s); C: exclude only for `restricted_actor` refusals | v16 §11.17 says "the other admin-equivalent users are notified" without considering the target; D-6 requires audit only | Choose A, B or C. **Recommendation only:** B. The suspension-target exclusion is unaffected by any option | F1, F2; §E.2, §F.7 item 3 |
| U-18 | What the target of a pending containment request may see | See section 5 | Choose among A–D and answer the sub-questions | §E.2 row 1, §E.2b, §D.8, §F.2, §F.7 item 15; future request read functions; `listAuditEvents` |

**Note on U-11:** r5 §G.9 lists U-11's "Affects" as "C2". No decision C2 exists in any revision; r5's own C5 row lists U-11 among its conditions, and §C.5 discusses `Retry-After`. This package therefore links U-11 to C5. r5 itself is not changed; this is recorded for the owner as a minor inconsistency in r5.

---

## 5. U-18 in detail: containment-request visibility

### 5.1 The problem

v16 §11.17 lets a **restricted actor** (for example, an account recently recovered and still under restriction) *request*, but not perform, three protective actions against another user: `contain_disable`, `contain_revoke_sessions` and `contain_revoke_devices`. Another admin must approve. The approver must be neither the requester, nor the target, nor in the target's restricted set.

The question is what the **target** may learn while such a request is pending. If the target is hostile or compromised and learns early, it may be able to defeat the request before anyone approves it. If the target is legitimate (perhaps the victim of the restricted actor), hiding the request delays their awareness.

### 5.2 Documented evidence (verified in r5 §E.2b)

- v16 §11.17: "Requests, approvals, refusals and executions are all audited, and admins are notified, with no credentials in either." It does **not** say whether the target, as an admin, is among those notified.
- v16 §11.17, for **company suspension requests only**: "The target is never notified of the request, never sees it in any tenant listing, and cannot cancel it." **No equivalent rule exists for containment requests.**
- v16 §11.13: approval re-checks the target's digest (effective triples, status, email, authenticator, Google link and lockout state, including `locked_until`). Any change invalidates the request.
- v16 §11.17: while the target has a pending clearance attempt, both filing and approving a containment request are refused.
- Contract `listAuditEvents`: permission `audit.view`, scope `all`, filterable by `entityType`, `entityId` and `actorUserId`. 00008 seeds `audit.view` as a tenant code, `admin_assignable`, `sensitive = false`.
- The contract has no operation that lists or retrieves account-action requests. The only proposed screen, 04-04, is not implementation-ready (A9).

### 5.3 Proposed (not approved) behaviour that creates the exposure

- r5 §E.2 row 1: `security.approval_requested` goes to "active admin-equivalent users other than the requester", which as written **includes an admin-equivalent target**.
- r5 §D.8: `account_action.requested` is written with the target as its `entity_id`, so an `audit.view` holder could find it by filtering on the target.

### 5.4 Not verified, and not verifiable today

- Who may call the future request-listing and detail functions, and whether they filter out the target.
- Whether a 04-04 deep link would show the request to the target.
- How Prompt 07 will expose audit details.
- Whether a hostile target can, in practice, change a digest field or start a clearance attempt on demand. **No Go handler exists.** r5 gives examples only as conditional: lockout state *might* change through the target's own failed sign-ins, and a Google link *might* change if Prompt 07 provides a self-service link flow.

### 5.5 The four channels at issue (r5 §E.2b)

1. The `security.approval_requested` notification.
2. A future request listing.
3. A future request detail view.
4. The tenant audit log through `listAuditEvents`.

(`security.access_removed` is sent only after execution, so it is out of scope.)

### 5.6 Hostile-target scenario (an inference in r5, not a verified capability)

A hostile or compromised admin-equivalent target learns of the request through channel 1, 2, 3 or 4. While it is pending, it may be able to change a digest field so approval fails, start a clearance attempt that blocks approval, or take damaging action before approval. The containment workflow exists because the requester cannot act directly, so early disclosure weakens its purpose. The suspension rule shows v16 already treats this risk as real for that flow.

### 5.7 Legitimate-target trade-off

A legitimate target seeing the request could warn other admins and complete clearance (Step A, then Step B). Hiding it delays that. Under every option, the other admins, who approve or reject, are still told.

r5 adds (§E.2b, [r5]): under Options B and C, a legitimate target gets **no warning of the pending request**. The clearance notifications (§E.2 #7–#10) are not a substitute: they fire only on clearance events, not on the filing of a containment request. Under B or C, a legitimate target learns of the request only when the approved action takes effect on its own account, or from another admin. (`security.access_removed` goes to active admin-equivalent users; whether a contained target still counts as one is not stated by any source.)

### 5.8 Edge case: the target is the only other active admin-equivalent user

v16's approver rule then leaves **no eligible approver**, so the request can never be approved. v16 §11.17 gives the restricted actor other routes: immediate role revocation (subject to D-3), the second-admin bootstrap, or a company suspension request (whose target exclusion is unconditional). If the target is excluded from channel 1, a containment request in this situation notifies nobody, but it is still audited. Whether filing should be refused when no eligible approver exists is part of U-18; no source says.

### 5.9 Options, exactly as written in r5

| Option | Rule (r5 wording) | Advantages (r5) | Disadvantages (r5) |
| --- | --- | --- | --- |
| **A**, status quo of the proposal | The target is treated like any other admin, on every channel | No new rules; a legitimate target is warned | Tips off a hostile target before approval; undermines containment |
| **B**, mirror the suspension rule for containment | While a containment request is pending: the target gets no `security.approval_requested`, cannot list or retrieve it, and is filtered from `account_action.requested` rows about itself in `listAuditEvents` | Consistent with the existing suspension exclusion; closes every known channel | Needs a new filtering rule for audit reads, which changes what `audit.view` returns. A legitimate target is not warned. More to test |
| **C**, notification and listing only | As B for channels 1–3, but audit access stays as `audit.view` defines it | No change to audit semantics; closes the cheapest channels | A target holding `audit.view` can still find the request. The protection is partial and must be documented |
| **D**, differ by action | Rules vary between `contain_disable`, `contain_revoke_sessions` and `contain_revoke_devices` | Could tune usability | **No source gives a reason to treat the three differently.** All three are the same §11.17 class of protective action. More complexity for no identified gain |

### 5.10 Security and operational consequences (explanation of the r5 table)

- **A:** *Security:* every channel stays open to a hostile admin-equivalent target, which can then try to invalidate or block the request. *Operational:* nothing new to build; a legitimate target is warned.
- **B:** *Security:* all four known channels are closed to the target while the request is pending. *Operational:* `audit.view` would no longer return every company event to every holder, which is a change to audit semantics and must be built and tested; a legitimate target gets no warning of the pending request (r5 [r5] note: clearance notifications #7–#10 are not a substitute, because they fire only on clearance events); in the edge case nobody is notified, although the request is audited.
- **C:** *Security:* channels 1–3 are closed, but a target holding `audit.view` can still find the request through the audit log; this gap would have to be documented. *Operational:* no change to audit semantics; same legitimate-target delay as B for targets without `audit.view`.
- **D:** *Security and operational:* adds per-action rules with no source-supported reason; more to build and test.

### 5.11 Claude's recommendation (recommendation only — not approved)

- **Option B, applied the same way to all three actions.** Reasons given in r5: it is consistent with v16's explicit suspension-target exclusion, it closes every known channel, and the other admins who can act are still told.
- You are also asked to say whether the no-eligible-approver case refuses filing and points the restricted actor to the §11.17 alternatives.
- **If you do not want audit reads changed, Option C** is the honest fallback, with its gap recorded.
- Under B or C, a legitimate target is not warned of the pending request; whether that delay is acceptable is part of U-18.
- **U-17 does not resolve U-18.** Choosing B for U-17 would not stop a target learning of containment through the U-18 channels. The suspension-target exclusion is unaffected by any option.
- r5 changes no permission code, notification type, audit name or audit-visibility rule; each option is a description for you, not a design change.

### 5.12 What you are asked to answer for U-18

1. Option A, B, C or D (or another answer).
2. Whether the three containment actions are treated the same.
3. Whether filing is refused when no eligible approver exists.
4. Whether hostile or restricted targets are treated differently from legitimate ones.

---

## 6. Dependencies: what must be decided before what

### 6.1 Decision-to-question dependencies

| Must be answered first | Before these decisions can be fully settled |
| --- | --- |
| U-1 | B7 (and outbox writers, §G.3 item 7) |
| U-2, U-3, U-7, U-12 | D1 |
| U-4, U-5, U-10, U-11 | C5 |
| U-6 | A5; U-16 follows U-6 |
| U-8 | A7 (and the 428 wording for A5) |
| U-9 | A4 (A4-2) and F2 |
| U-10 | A8, C1, C5, F3 |
| U-13 | E1 |
| U-17 | F1, F2 (notification recipients) |
| U-18 | §E.2 row 1 recipients for account-action requests; future request read functions; `listAuditEvents` behaviour |

### 6.2 Decision-to-decision dependencies

Stated in r5:

- **B4 depends on F1** (B4 is "conditional on F1").
- **A8, C1, C5 and F3 all depend on U-10**, so they should be settled together with it.
- **A9 (Defer)** blocks screen 04-04; F2 is a design dependency only and does not un-defer A9 (§F.2, §G.6 item 6).
- **B3** depends on the v16 §11.10 partial unique index, a migration 00009 item.

*Package author's inference, not a dependency stated in r5's register:* because F3 defines the typed result and commit switch that A8 and E10 use (§F.3), it may be easier to decide F3 before A8, C1 and C5. r5 does not require that order.

### 6.3 Order before any implementation

Per r5 §G.6 item 1 and §G.8, implementation of anything needs, in order:

1. Your decisions in §G.8 and answers to the relevant U-questions.
2. A **separate explicit instruction** authorizing implementation (migration 00009, contract changes, Prompt 07).
3. The Prompt 07 prerequisites in section 7.2 that apply to the item being built.

---

## 7. Remaining evidence gaps and Prompt 07 prerequisites

### 7.1 Unresolved dependencies (r5 §G.6, items 1–11)

1. Owner approval of every decision in §G.1, through §G.8.
2. D21 lifetimes still pending (decision status P2): `invitation_max_seconds`, `email_verification_seconds`, `first_admin_reissue_min_seconds` and others. Not needed by E8–E10; needed by Stage D invitations and clearance.
3. Decision status P1 and P3–P7 still pending.
4. The password-reset outbox kind is not in the approved list; none is proposed (U-14).
5. Mailer key provisioning (`app.mailer_keys`, owner-only) and the `acube_mailer` role; every outbox writer fails closed until they exist. The outbox claim protocol is undecided (U-1).
6. Contract operations for role-grant approve, reject and cancel (A9, deferred); until then 04-04 is not implementation-ready.
7. Public invitation and email-confirmation page routes, and final `link_path` values (Prompt 07).
8. Read functions for the request lists (Prompt 07).
9. The v16 §11.10 partial unique index on open invitations (00009).
10. No Go code exists yet; the transaction-owner rules in §F.3 cannot be checked against code now.
11. Screens 04-08, 04-09 and 16-05 stay "design reference only" until these decisions are approved **and** implemented and verified (`CANDIDATE_R1_APPROVAL.md` §3.3). 04-04 also depends on item 6.

### 7.2 Prompt 07 prerequisites (r5 §G.6, recorded by r4)

These are requirements, not decisions. **None is satisfied by anything in the repository today.**

1. A request-validation boundary with the observable behaviour in §C.2a, whatever framework is chosen. No library is selected.
2. Rejection of duplicate JSON properties, with one canonical parse shared by validation and handler; the status (400 or 422) recorded in `ERRORS.md`.
3. One consistent CSRF failure response, with a status and code, defined in `ERRORS.md` or `AUTHENTICATION.md`. None is invented.
4. Approved `two-step` rate-limit values (decision status P3), enforced before the database call with shared counters, before E10 is implemented.
5. Approved `standard-write` values (P4), and monitoring of refusal volume, before refusal endpoints are implemented.
6. The order and binding of `Idempotency-Key` and `If-Match` for `requestRoleChange`, and duplicate-free replay (§A.8). Related to U-8.
7. Per-operation `22023` mapping, with unknown SQLSTATEs giving 500 (§F.3).
8. The employee-to-user lookup for `revokeEmployeeInvitation`, inside the same transaction through the bound tenant (§B.4).
9. Actor verification: pgTAP plus targeted source review or a static check (§D.6). pgTAP alone does not prove actor data flow; U-7 stays open.

### 7.3 Evidence limits

- Generated types are not evidence of runtime validation.
- No Go handler behaviour is claimed as implemented, because no Go code exists.
- All seven contract rate-limit policies are `pending-owner-approval` with no numbers; locked-request audit rows have no effective bound until P3 values are approved.
- The U-18 listing, detail and audit-exposure channels cannot be verified until Prompt 07.

### 7.4 Review record

- Codex reviewed r4 (round 1: two wording findings, CX-1 Medium and CX-2 Low) and verified r5 (round 2: no new findings). Details are in the review log.
- That review checked the proposal's accuracy and consistency. **It did not and cannot approve any security decision.**

---

## 8. Owner decision checklist

This mirrors r5 §G.8 for convenience. **The record that counts is r5 §G.8**; filling this copy does not replace it. Nothing below is pre-filled. For each line write Approve, Approve with amendments (with the amendment), Defer or Reject, then date and initial.

### 8.1 Decisions

| ID | Recommended | Owner decision | Owner notes | Date / initials |
| --- | --- | --- | --- | --- |
| A1 | Approve | ☐ ________ | | |
| A2 | Approve | ☐ ________ | | |
| A3 | Approve | ☐ ________ | | |
| A4 | Approve with amendments | ☐ ________ | | |
| A5 | Approve with amendments | ☐ ________ | | |
| A6 | Approve | ☐ ________ | | |
| A7 | Approve | ☐ ________ | | |
| A8 | Approve | ☐ ________ | | |
| A9 | Defer | ☐ ________ | | |
| B1 | Approve | ☐ ________ | | |
| B2 | Approve with amendments | ☐ ________ | | |
| B3 | Approve | ☐ ________ | | |
| B4 | Approve (conditional on F1) | ☐ ________ | | |
| B5 | Approve | ☐ ________ | | |
| B6 | Approve | ☐ ________ | | |
| B7 | Unresolved | ☐ ________ | | |
| C1 | Approve | ☐ ________ | | |
| C3 | Approve | ☐ ________ | | |
| C4 | Approve | ☐ ________ | | |
| C5 | Approve with amendments | ☐ ________ | | |
| C6 | Approve | ☐ ________ | | |
| C7 | Approve | ☐ ________ | | |
| D1 | Approve with amendments | ☐ ________ | | |
| E1 | Approve | ☐ ________ | | |
| F1 | Approve with amendments | ☐ ________ | | |
| F2 | Approve with amendments | ☐ ________ | | |
| F3 | Approve with amendments | ☐ ________ | | |
| F4 | Approve | ☐ ________ | | |
| F5 | Approve | ☐ ________ | | |

Implementation authorized for every row above: **NO**.

### 8.2 Unresolved questions

| ID | Owner answer | Date / initials |
| --- | --- | --- |
| U-1 | ☐ ________ | |
| U-2 | ☐ ________ | |
| U-3 | ☐ ________ | |
| U-4 | ☐ ________ | |
| U-5 | ☐ ________ | |
| U-6 | ☐ ________ | |
| U-7 | ☐ ________ | |
| U-8 | ☐ ________ | |
| U-9 | ☐ ________ | |
| U-10 | ☐ ________ | |
| U-11 | ☐ ________ | |
| U-12 | ☐ ________ | |
| U-13 | ☐ ________ | |
| U-14 | ☐ ________ | |
| U-15 | ☐ ________ | |
| U-16 | ☐ ________ | |
| U-17 | ☐ ________ | |
| U-18 | ☐ ________ (option, and answers to 5.12 items 2–4) | |

### 8.3 Separate confirmations (from r5 §G.8)

- ☐ The owner confirms that approval of this proposal does **not** authorize migration 00009, contract changes or Prompt 07 work.
- ☐ The owner instructs whether a read-only Codex review of r4 is to be requested before approval (AGENTS.md). *(Record only: Codex reviews of r4 and r5 were run on 2026-12-09; see the review log. This box remains for the owner.)*

---

## 9. Accuracy review of this package

- **Reviewer:** OpenAI Codex, through the installed Claude Code plugin, read-only sandbox. It was asked to check accuracy against r5 only, and **not** to approve or recommend any security decision.
- **Round 1 (fresh thread, high effort):** two findings.
  - **PK-1 (Medium):** section 6.2 stated broader dependencies ("Part F underpins A4, B2/B4…; F3 underpins A8, C1, C5") than r5's register supports. *Fixed:* section 6.2 now lists only dependencies stated in r5, and the F3 ordering point is labelled as the package author's inference.
  - **PK-2 (Low):** section 5.7 omitted r5's clarification that clearance notifications do not warn a legitimate target of a pending request, and when the target would learn of it. *Fixed:* the r5 text is now summarised in section 5.7.
  - Codex's round 1 verdict: "substantially faithful to r5, with one unsupported dependency inference and one material U-18 clarification omitted."
- **Round 2 (same thread, medium effort):** "No new findings." Verdict: "The inspected revisions accurately reflect r5 on these points; this is not approval of any security decision."
- **Status:** `CODEX_REVIEWED` for accuracy. This section was written after round 2 and was not itself reviewed by Codex.
