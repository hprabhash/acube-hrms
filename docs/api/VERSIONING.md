# Versioning, compatibility and deprecation

- **Status:** Approved by the project owner, 2026-12-06

There was no earlier versioning policy, so the API starts at `/api/v1` (Prompt 05).

## Versions

- The major version is in the path: `/api/v1`. The contract's `info.version` is the contract revision (`1.0.0-draft.1` until approved).
- Within `v1`, only compatible changes are made. A breaking change needs a new major version served alongside `v1`, or the owner's explicit approval while there are no external clients.

## Compatible and breaking changes

| Compatible                                             | Breaking                                                                  |
| ------------------------------------------------------ | ------------------------------------------------------------------------- |
| New operation, new optional request field or parameter | Removing or renaming an operation, field, parameter or enum value         |
| New response field                                     | Making an optional request field required, or tightening validation       |
| New error `code`                                       | Changing a field's type or meaning                                        |
| New enum value in a response, documented first         | Changing authentication, a permission or a scope so existing callers fail |

Clients must ignore unknown response fields and handle unknown enum values without failing.

## Checks

`openapi/scripts/check-breaking.sh` runs oasdiff (ADR-006) against the contract on `origin/develop` and fails on breaking changes. This first version has no baseline. Its self-test proves that removing a path is reported. CI will run it on every pull request (Prompt 12). A breaking change the owner has approved is listed, with its approval, in `openapi/approved-breaking-changes.txt`; the check ignores only that change on that operation, and its self-test runs with the list in effect, so an approval cannot hide another break.

## Deprecation

1. Mark the operation or field `deprecated: true` and describe the replacement.
2. Responses from deprecated operations carry `Deprecation` and `Sunset` headers (RFC 9745, RFC 8594), added with the handlers in Prompt 07.
3. Keep it for at least one release after the replacement ships. The owner sets the removal date; removal is a breaking change.
