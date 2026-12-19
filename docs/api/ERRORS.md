# Errors

- **Status:** Approved by the project owner, 2026-12-06

Every error is an RFC 9457 problem document with media type `application/problem+json`:

```json
{
  "type": "/problems/validation-failed",
  "title": "Some fields need attention",
  "status": 422,
  "code": "validation_failed",
  "detail": "Optional explanation for this occurrence.",
  "instance": "/api/v1/employees",
  "requestId": "01JEXAMPLE0000000000000007",
  "errors": [
    {
      "pointer": "/joiningDate",
      "code": "required",
      "message": "Joining date is required."
    }
  ]
}
```

- `type` is a relative URI under `/problems/`; `code` is the stable value clients branch on. Titles may be reworded; codes may not.
- `requestId` equals the `X-Request-Id` header, so support can find the request in logs and the audit trail.
- `detail` never contains secrets, stack traces, SQL, or another user's data. Server errors return a generic `500`.
- Field errors use JSON Pointers into the request body (RFC 6901); for parameters, the parameter name.

## Status codes

| Status | Code examples                                                                                              | When                                                                                                       |
| ------ | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 400    | `malformed_request`                                                                                        | Body is not one valid JSON value, has a duplicate member name at any depth, or nests deeper than 64 levels |
| 401    | `unauthenticated`, `invalid_credentials`, `reauth_locked`                                                  | No valid session; wrong credentials (always generic); a wrong re-authentication reached the lockout and signed the person out (D-04) |
| 403    | `forbidden`, `self_approval`, `recent_two_step_required`, `reauth_required`, `sign_in_again_required`      | Permission or scope missing; deciding one's own request; a sensitive change needs a recent two-step; starting enrolment needs the password typed again, or for a Google-only person a sign-in within 10 minutes (D-04) |
| 404    | `not_found`                                                                                                | Missing, another company's, or out of scope: deliberately indistinguishable                                |
| 409    | `duplicate_code`, `overlapping_period`, `already_published`, `assignment_not_billable`, `step_not_pending`, `two_step_not_enabled`, `two_step_already_enabled`, `idempotency_in_progress`; platform (IMP-129): `no_change`, `tenant_identifier_taken`, `tenant_not_created`, `reissue_not_available`, `two_step_not_enrolled`, `two_step_already_verified` | Conflicts with current state                                                                               |
| 412    | `stale_version`                                                                                            | `If-Match` does not match the current `ETag`                                                               |
| 413    | `payload_too_large`                                                                                        | JSON body over 1 MiB (uploads have their own limits, D8)                                                   |
| 415    | `unsupported_media_type`                                                                                   | Body is not `application/json`                                                                             |
| 422    | `validation_failed`, `idempotency_key_reused`, `mandatory_notification`, `enrolment_code_invalid` (E10)    | Validation failed; key reused with a different body; a platform enrolment code that is not the stored one                                                        |
| 428    | `if_match_required`                                                                                        | `PATCH` without `If-Match`                                                                                 |
| 429    | `rate_limited`, `sign_in_temporarily_locked`, `two_step_locked`                                            | Rate limit or lockout; see `Retry-After`                                                                   |
| 500    | `internal_error`                                                                                           | Unexpected failure                                                                                         |
| 503    | `unavailable`                                                                                              | A dependency is down or the server is shutting down; never names the cause                                 |

Every operation declares `429` and a default problem response; operations with path parameters declare `404`, operations with a body declare `422`, and `PATCH` operations declare `412` and `428`. The contract check enforces this.

**Request bodies (r5 §C.2a; IMP-039).** Every JSON body passes one boundary, in this order: media type (415), size (413), JSON syntax (400 `malformed_request`: invalid JSON, trailing data, a duplicate member name anywhere, even with the same value, or nesting over 64 levels), then the operation's contract schema (422 `validation_failed`). The 422 `errors` list one entry per problem, with an RFC 6901 `pointer` and one of these codes: `required`, `unknown_property`, `type`, `pattern`, `format`, `too_long`, `too_short`, `not_allowed`, `out_of_range`, `too_few`, `too_many`, `duplicate_items`, `invalid`. Messages are fixed text and never repeat a submitted value. Every request object is closed (`additionalProperties: false`, a contract rule). Nothing that fails reaches a handler or the database.

Prompt 07 added `payload_too_large` (413), `unsupported_media_type` (415) and `unavailable` (503), served under each operation's default problem response (IMP-034). The final list of codes is fixed when the handlers are written (Prompt 07); a new code is a compatible change, renaming or removing one is breaking ([VERSIONING.md](VERSIONING.md)).

**Access refusals (S3, IMP-060).** A delegation or restricted-actor refusal that the database records (v16 D-6, 11.17; Stage D §4) commits its audit record (`user.action_refused`) and answers `403` with the reason as the code: `delegation_self` (one's own access), `delegation_missing_may_assign` (the role holds a code the caller may not assign, D-1), `delegation_branch_scope` (branches outside the caller's assignment scope, D-12), `not_dominant` (the target holds rights the caller may not assign, 11.8), `delegation_last_admin` (the last active administrator, D-3), `restricted_actor` (11.17) and `no_eligible_approver` (a containment no other administrator could approve, IMP-002a; KL-20). The code is shown only to the actor and never names another company's data. `409` adds `no_change` (the change is already in place), `invalidated` (a request that no longer applies, for example `account_changed` when the person's sign-in changed after a grant request, D-07) and `clearance_pending` (a containment waits while a security check is in progress for the person, D-07). A change that needs a second approval is not an error: `202` with the pending request's ID.
