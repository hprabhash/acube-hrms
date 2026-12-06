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

| Status | Code examples                                                                                              | When                                                                        |
| ------ | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| 400    | `malformed_request`                                                                                        | Body is not valid JSON                                                      |
| 401    | `unauthenticated`, `invalid_credentials`                                                                   | No valid session; wrong credentials (always generic)                        |
| 403    | `forbidden`, `self_approval`                                                                               | Permission or scope missing; deciding one's own request                     |
| 404    | `not_found`                                                                                                | Missing, another company's, or out of scope: deliberately indistinguishable |
| 409    | `duplicate_code`, `overlapping_period`, `already_published`, `assignment_not_billable`, `step_not_pending` | Conflicts with current state                                                |
| 412    | `stale_version`                                                                                            | `If-Match` does not match the current `ETag`                                |
| 422    | `validation_failed`, `idempotency_key_reused`, `mandatory_notification`                                    | Validation failed; key reused with a different body                         |
| 428    | `if_match_required`                                                                                        | `PATCH` without `If-Match`                                                  |
| 429    | `rate_limited`, `sign_in_temporarily_locked`, `two_step_locked`                                            | Rate limit or lockout; see `Retry-After`                                    |
| 500    | `internal_error`                                                                                           | Unexpected failure                                                          |

Every operation declares `429` and a default problem response; operations with path parameters declare `404`, operations with a body declare `422`, and `PATCH` operations declare `412` and `428`. The contract check enforces this.

The final list of codes is fixed when the handlers are written (Prompt 07); a new code is a compatible change, renaming or removing one is breaking ([VERSIONING.md](VERSIONING.md)).
