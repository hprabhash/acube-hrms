# Prompt 07 front-end and back-end dependencies from design handoff 2026-12-08

- **Date:** 2026-12-08. **Status:** input for Prompt 07 planning. Prompt 07 is not started.
- **Backend baseline:**
  - migration 00008: implemented, Gate 1 closed; local, uncommitted;
  - Stage D (00009): **not implemented**, and its audit, notification and refusal proposal awaits approval.

  Everything below that depends on Stage D is pending verification.
- **Authority:** approved decisions and design v16 override the handoff where they conflict ([conflicts and gaps](CONFLICTS_AND_GAPS.md)).

## 1. Authentication and sessions

- Sign-in (16-01): password and Google only; the Microsoft 365 button stays hidden (X-12, AUTH-015). Failure responses must not reveal whether an account exists. Rate limiting and unknown-account monitoring are required (Gate 1 closure; D7 architecture; numbers pending).
- Every data request starts with `bind_session` in its own transaction; pgx pool reset on release (design v16, pool hygiene).
- Two-step (16-02): mandatory for privileged roles (BR-SEC-001). "Trust this device" and "keep me signed in" are for non-privileged roles only.
- Password reset: candidate r1 uses the emailed single-use token (16-04-c1, X-33); the contract is unchanged. Build to it once the candidate is approved. Reset requests for accounts that are not active, or in a suspended company, send nothing and return the generic response (v16 11.6, 11.13).
- Invitation acceptance: candidate r1 16-03-c1 is one step and built to the contract (`inspectInvitation`, `acceptInvitation`, Google `accept_invitation`). The prototype's six steps are superseded (X-26). Expiry comes from the server's `expiresAt`, because `invitation_max_seconds` is undecided.
- Platform admins: separate sign-in, enrolment-token flow and session (D22 values). Candidate screens are 16-05-c1 and 16-06-c1. `startPlatformTotpEnrolment` needs a parameter for the one-time enrolment code (v16 11.6).
- Server-generated request IDs with no secrets (Gate 1 closure).

## 2. Roles and permissions

- Authorize by permission code, never by persona or role name. Menus are the union of the user's permissions (handoff "Non-negotiables").
- Hide what the user can never do; disable with a reason what is temporarily unavailable; 403 page for direct URLs (`interaction-specifications.md` §16). The UI is advisory only: PostgreSQL enforces every rule.
- `grantUserRole`: implement the approved additive change (202 with the pending request ID; scopes `[branch, all]`) after Stage D is verified.
- 04-01 is redesigned in candidate r1 (04-01-c1 to 04-04-c1): `use` and `may_assign`, branch scope, sensitive codes, and pending, rejected, revoked and invalidated states. Actions come from a server answer per viewer and target (`PERMISSION-MATRIX.md`), so Prompt 07 needs an endpoint or field for an effective-permissions view and allowed actions.

## 3. Branch scope

- The sidebar footer shows "All branches" or the user's branch; branch scope filters admin lists and KPIs (`navigation-flows.md`). The server derives scope from grants, never from a client-sent branch.
- Employee edit scope follows the position in effect on the company's business date (R3-F1).
- Structure changes need an all-branches grant (Gate 1 F3). Assignment scope rules D-12 (Stage D).

## 4. Approval workflows

- Generic approvals (`listApprovalInbox`, `getApprovalRequest`, `decideApprovalStep`): leave, WFH, timesheet and IT chains wait for business rules (X-27).
- Security approvals (Stage D, no screens yet): sensitive and admin-equivalent grants, role changes, account actions, containment. Approver exclusions, stale-version and digest refusals, single-admin companies waiting for the second-admin bootstrap.

## 5. Invitations and account recovery (Stage D, pending)

- Invitation tokens go only to the encrypted outbox. No API response carries a token. Re-issue revokes the open invitation; bootstrap invitations use only the platform paths.
- Recovery actions go through `admin_request_account_action` only. The clearance flows (Step A, then Step B email confirmation or change with re-authentication) need screens and contract operations.
- Second administrator: tenant request and cancel; platform list and fulfilment; the two approved clocks (604,800 s and 259,200 s).
- Company suspension requests: tenant filing; the platform sees only company, reason code, time and status; the target is never told.

## 6. Audit events

- Contract names; database-written names reserved (Gate 1 decision 5). The 40 new Stage D names await approval.
- The 15-03 audit log shows actor, action, module, IP and before and after detail. Unauthenticated events show no actor user and no IP until trusted-proxy handling exists. Details never contain tokens, hashes or secrets.

## 7. Notifications and the outbox

- In-app notifications use the existing contract. Security types and titles await approval (Stage D proposal, section 3).
- Email only through `app.auth_email_outbox`, encrypted to the active mailer key (owner-only `app.mailer_keys`, approved, not built). Prompt 07 builds the mailer role (`mailer_claim_next`, `mailer_mark_sent`) and keeps the private key in the mailer's secrets.
- 15-04 email templates: placeholders must never include tokens in logs or previews.

## 8. Structured authorization-refusal responses

- Generic `404` for absent or foreign targets (`ACB04`); `412` for stale versions (`ACB06`); `409` for uniqueness; `422` for validation.
- Stage D proposal section 4: delegation and restricted-actor refusals return a refusal outcome that maps to `403`, without revealing other companies' data. Pending approval.
- Never forward PostgreSQL `DETAIL` text (IR2-I1).

## 9. Pagination, filtering and data

- Lists use the contract's cursor pagination (`cursor` parameter). Boxed tables (§29) have a pagination footer; tables must fit 1440px except wide financial tables.
- Filters named in the specs: audit log by module, actor and date; companies by all, active, trial, suspended (trial waits for BR-PLAT-001); approvals by type with counts.
- Counts shown in stats strips (§28) and sidebar badges need count operations or fields. Most have none in the contract yet.
- Masked values: reveal is a server request, permission-checked and audited (PRD HR-009). No reveal operation is in the contract yet.

## 10. Loading and error handling

- Skeletons, empty, filtered-empty and error states for every list (`loading-and-error-states.md`, §15); offline and maintenance pages (15-05).
- Optimistic UI must not be used for security actions: show pending until the server confirms, because a grant may become a pending request.

## 11. API contract gaps found

1. `grantUserRole` 202 and scopes (approved, not yet made).
2. Stage D operations: grant, role-change and account-action requests and decisions; second-admin request, cancel, list and fulfil; first-admin re-issue; suspension requests (tenant and platform); clearance (email confirmation and change, cancel); invitation re-issue and revoke.
3. Admin listing of other users' sessions (15-03), with its permission code.
4. Reveal of masked values (01-03, 03-03).
5. Platform usage and health aggregates (15-02).
6. Tenant billing and branding (02-05, 02-06), only if decided (X-24, X-25).
7. IT, asset and software approval request types (05-04, 11-05), only after the rules exist.
8. Help-desk routing (02-03), passport and visa fields (01-03), counts for badges and stats.

## 12. Added by candidate r1 (2026-12-08)

Candidate r1 is approved as the design reference (`CANDIDATE_R1_APPROVAL.md`). The items below are still dependencies, not new rules.

**Blocked pending explicit owner approval:** E8 role editing (and role creation), E9 invitation revocation, and E10 first platform enrolment. Prompt 07 must not invent their permission codes or implement them until the owner approves the decisions and the contract changes.

1. **An effective-permissions view** for a person (code, right, branch scope, source role), and the viewer's allowed actions per target. These cover dominance, D-3 and restrictions, so the UI never infers actions from a role name.
2. **Permission codes the owner must decide:**
   - role editing (none in the catalogue; no contract operation either, 04-08-c1);
   - revoking an invitation without re-sending (`admin_revoke_invitation`, 04-09-c1);
   - recovery actions and clear protection;
   - containment requests;
   - second-admin request and platform fulfilment;
   - company suspension request and platform action;
   - first-admin re-issue;
   - listing other users' sessions.
3. **Undecided values the screens show only from the server:** `invitation_max_seconds`, `email_verification_seconds`, `first_admin_reissue_min_seconds`.
4. **Security notification types, titles and email kinds:** none are approved (Stage D proposal §3). The target of a suspension request must never receive anything about it.
5. ~~Canonical employee payroll and projects routes (X-28).~~ **Resolved, owner, 2026-12-08:** `/me/payroll` (tabs `?tab=ytd`, `decl`, `proofs`) and `/me/projects`.
6. **Implementation rules from the review:**
   - reason fields are textareas with a 500-character counter;
   - dates never wrap;
   - initials come from grapheme clusters (Tamil);
   - numbers use `en-IN` grouping and plural rules;
   - no optimistic UI on security actions.
7. **Added by the final refinement (2026-12-08):**
   - an invitation expiry field in the invited-user list;
   - an enrolment-code parameter on `startPlatformTotpEnrolment`;
   - a role-change request, decision and cancel operation set (v16 11.12 B);
   - focus trapping, focus return, and error-summary focus behaviour, which the static prototypes don't implement (`ACCESSIBILITY-REPORT.md` §4).
