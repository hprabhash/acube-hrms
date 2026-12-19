# ACUBE HRMS API

- **Status:** Approved by the project owner, 2026-12-06
- **Contract:** [`openapi/openapi.yaml`](../../openapi/openapi.yaml) (generated from `openapi/src/`; OpenAPI 3.1.1)
- **Decisions:** ADR-006 (contract and code generation), ADR-007 (sessions), ADR-008 (tenancy and permissions), BR-AUTH-002, BR-PRJ-001
- **Related:** [AUTHENTICATION.md](AUTHENTICATION.md), [ERRORS.md](ERRORS.md), [VERSIONING.md](VERSIONING.md), [EXAMPLES.md](EXAMPLES.md), [TOOLING.md](TOOLING.md)

The API is a product for the Next.js app and future mobile clients. The contract is written first; the TypeScript client (`@acube/api-client`) and the Go server types are generated from it, never written by hand. No handler exists yet: the Go backend arrives in Prompt 07, so nothing described here is enforced until then.

## 1. Scope

The contract covers the approved foundation and project functionality: 95 operations.

| Area           | Operations                                                                                                                      | Requirements                                    |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Authentication | Password sign-in, two-step verification, Google sign-in, sign-out, session, password reset, invitations                         | AUTH-001 to AUTH-016, HR-005                    |
| My account     | Profile, password, sessions, authenticator and recovery codes, trusted browsers, masked bank accounts, my projects, my holidays | PORT-002, PORT-003, PRJ-004, AUTH-011, AUTH-014 |
| Notifications  | Inbox, unread count, mark read, preferences, delivery state                                                                     | NOTIF-001, NOTIF-003                            |
| Organization   | Security settings, branches, departments, designations, holiday calendars                                                       | ORG-003 to ORG-005, HR-015                      |
| Access         | Permission catalogue, roles, users, disable and enable sign-in, revoke sessions, role grants with branch scope                  | RBAC-001 to RBAC-006, AUTH-013                  |
| People         | Directory, employee records, positions, masked bank accounts, invitations, documents                                            | HR-001 to HR-005, HR-009                        |
| Files          | Pre-signed upload, completion, download link                                                                                    | SEC-003                                         |
| Approvals      | Inbox, request, decision (no routes)                                                                                            | APR-001, APR-002, APR-006                       |
| Projects       | Clients, projects, assignments with per-assignment billability                                                                  | PRJ-001 to PRJ-003, PRJ-007                     |
| Billing        | Rates on a date, rate history, set a rate, billable work without a rate                                                         | PRJ-007, BR-PRJ-001                             |
| Audit          | Audit log, export, background operation status                                                                                  | AUD-001                                         |
| Platform       | Platform sign-in, organizations, suspend and reactivate, platform audit                                                         | PLAT-001, PLAT-002, PLAT-004, PLAT-006, ORG-001 |

### Excluded: organization switching

A user belongs to exactly one company (BR-AUTH-002; conflict X-13, decided by the owner). The contract has no organization-switching or membership endpoints, and no URL, header, query parameter or body field selects a company. The company comes from the signed-in session only (ADR-008). `openapi/scripts/check-contract.mjs` fails the build if any parameter or request field names a tenant, company or organization ID outside the platform zone.

### Reserved modules

These have no paths, schemas, fields, permissions or workflows, because their business rules are not approved. The contract lists them in `x-acube-reserved-modules`, and the contract check fails if a path for any of them appears.

| Module                                        | Waiting for                                                          |
| --------------------------------------------- | -------------------------------------------------------------------- |
| Attendance and check-in                       | BR-ATT-001, BR-APR-001, BR-DATA-001                                  |
| Leave and work from home                      | BR-LVE-001, BR-LVE-002, BR-APR-001                                   |
| Timesheets                                    | BR-TIM-001, BR-APR-001                                               |
| Project income (PRJ-008)                      | BR-TIM-001, because income is approved billable hours times the rate |
| Assets, custody, licences and maintenance     | BR-AST-001, BR-APR-001                                               |
| Payroll and statutory                         | BR-PAY-001 to BR-PAY-003                                             |
| Salary structures                             | BR-PAY-002, BR-TAX-001                                               |
| Tax declarations and proofs                   | BR-TAX-001, BR-TAX-002                                               |
| Loans and advances                            | BR-LOAN-001, BR-TAX-002                                              |
| Reimbursements                                | BR-CLM-001, BR-APR-001                                               |
| Exits and full and final settlement           | BR-EXT-001, BR-GRT-001                                               |
| Approval routes, delegation, overdue handling | BR-APR-001                                                           |
| Self-service profile and bank change requests | BR-APR-001                                                           |
| Revealing masked identifiers                  | BR-DATA-001                                                          |
| Platform support access                       | BR-PLAT-002                                                          |
| Licences and trials                           | BR-PLAT-001                                                          |
| Reports and exports beyond the audit log      | BR-SCOPE-001 (report set and export limits)                          |

## 2. Conventions

| Topic                 | Rule                                                                                                                               |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Base path             | `/api/v1`, same origin as the web app ([VERSIONING.md](VERSIONING.md))                                                             |
| JSON names            | `camelCase` for fields and query parameters; `kebab-case` paths; `snake_case` enum values and error codes                          |
| Identifiers           | Internal UUIDs (version 7) in every URL. The employee ID (`ATS-000001`) is a display field and sign-in identifier, never a URL key |
| Instants              | RFC 3339 in UTC with `Z`, for example `2026-12-06T08:00:00Z`                                                                       |
| Business dates        | `YYYY-MM-DD`, in the organization's time zone (`session.organization.timezone`)                                                    |
| Date ranges           | Positions and rates: `effectiveTo` is exclusive. Assignments: `endDate` is inclusive, matching the database                        |
| Durations             | Whole numbers with the unit in the name, for example `idleTimeoutMinutes`                                                          |
| Money                 | `{ "amount": "1500.00", "currency": "INR" }`: the amount is a decimal string, never a float; ISO 4217 currency                     |
| Other decimals        | Decimal strings, for example `allocationPercent: "50.00"`                                                                          |
| Nulls                 | A field present in a schema is always returned; unknown values are `null`, not omitted                                             |
| Paging                | Cursor-based: `limit` (1 to 100, default 25) and `cursor`; responses carry `page.nextCursor`, null on the last page                |
| Filtering and sorting | Named query parameters per list; `sort` takes a listed field, prefixed with `-` for descending                                     |
| Creation              | `201` with `Location` and `ETag`. Creating `POST` requests accept an optional `Idempotency-Key` (1 to 100 visible ASCII characters, kept 24 hours per person and operation): a retry with the same key and body gets the original answer with `Idempotency-Replayed: true`; another body is `422 idempotency_key_reused`; a request still running is `409 idempotency_in_progress`. Only successes are kept (IMP-123) |
| Updates               | `PATCH` with a JSON body of the fields to change. `If-Match` is required: a stale value returns `412`, a missing one `428`         |
| Background work       | `202` with an `Operation` and `Location: /operations/{id}`; poll until `succeeded` or `failed`                                     |
| Correlation           | Every response carries `X-Request-Id`, also in problem bodies and audit events. Client-supplied request IDs are ignored            |
| Errors                | RFC 9457 problem details ([ERRORS.md](ERRORS.md))                                                                                  |
| Rate limits           | All seven policies approved (D7 P3 and P4, 2026-12-10; section 4)                                                                  |

## 3. Per-operation security declarations

Every operation declares, as OpenAPI extensions checked by `openapi/scripts/check-contract.mjs`:

| Extension               | Meaning                                                                                                                                                              |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `security`              | The session cookie, plus the CSRF header on anything that changes data. Public operations have `security: []` and must be on the short allowlist in the check script |
| `x-acube-public.reason` | Why a public operation is public                                                                                                                                     |
| `x-acube-authorization` | `permission` (a code from `x-acube-permission-catalogue`, or `self` for the caller's own records), allowed `scopes` and the `resourceCheck` the handler must make    |
| `x-acube-rate-limit`    | The named rate-limit policy                                                                                                                                          |
| `x-acube-sensitivity`   | `public`, `internal`, `personal`, `sensitive` or `secret`: drives logging, caching and masking rules                                                                 |
| `x-acube-audit`         | The audit event written, or `none`                                                                                                                                   |

**Object-level authorization (BOLA/IDOR).** Every record in a path is looked up within the caller's company and scope. A record that does not exist, belongs to another company, or is outside the caller's scope returns the same `404`, so existence is never disclosed (ADR-008). Each handler gets a cross-tenant denial test in Prompt 07.

**Permissions.** The codes in `x-acube-permission-catalogue` are derived from the rows of [ROLE_PERMISSION_MATRIX.md](../product/ROLE_PERMISSION_MATRIX.md); the matrix defines which roles get them by default. The approved billing defaults (BR-PRJ-001, 2026-12-06) give `finance_viewer` `projects.billing.view` and `org_admin` both billing permissions; each organization can change them (RBAC-003). The API authorizes by permission code, never by role name: the contract names permissions only. Nothing is enforced until the handlers exist (Prompt 07).

**Sensitive data.** Passwords, codes, tokens and account numbers are `writeOnly`. Bank accounts return only the last four digits. The one approved exception is the bank advice export (`exportPayrollBankAdvice`, owner decision Q-28, 2026-12-13), which returns full account numbers to holders of run management and bank-detail access covering everyone paid, audited per export; the contract check names it explicitly. Authenticator secrets and recovery codes are returned once. Pre-signed URLs are short-lived and must not be logged. Billing rates appear only on the Billing operations, which the contract check enforces; ordinary project and assignment responses never contain them.

**Audit.** The audit log is read-only through the API: there is no operation to change or delete an event.

## 4. Rate limits

The contract names seven policies (`sign-in`, `two-step`, `credential-recovery`, `standard-read`, `standard-write`, `upload`, `export`) and the `429` response with `Retry-After`, `RateLimit` and `RateLimit-Policy` headers. Counters are shared by every API server (D7 A4). A client address comes from forwarding headers only when the peer is a trusted proxy (D7 A5).

**Approved (D7 P3, by the owner on 2026-12-10):** the three identity policies have `status: approved` in the contract. The values below come from the decisions package (`.project/security/PROMPT06_FINAL_DECISIONS_PACKAGE.md` §3.3) and are implemented in `apps/api/internal/platform/ratelimit`. Numbers never appear in the contract.

| Policy                                                                   | Rule                           | Key            | Limit and window  | Counts        |
| ------------------------------------------------------------------------ | ------------------------------ | -------------- | ----------------- | ------------- |
| `sign-in` (password)                                                     | `failed-per-address`           | client address | 30 per 15 minutes | failures only |
| `sign-in` (password)                                                     | `per-identifier`               | identifier     | 10 per 15 minutes | every attempt |
| `sign-in` (Google start and complete)                                    | `google-per-address`           | client address | 30 per 15 minutes | every request |
| `two-step`                                                               | `failed-per-address`           | client address | 30 per 15 minutes | failures only |
| `two-step` (enrolment, recovery-code regeneration)                       | `enrolment-per-session`        | session        | 10 per hour       | every request |
| `credential-recovery` (request a reset)                                  | `reset-request-per-identifier-address` | identifier and address | 3 per hour (D-39) | every request |
| `credential-recovery` (request a reset)                                  | `reset-request-per-identifier-cap` | identifier     | 10 per hour (D-39) | every request |
| `credential-recovery` (request a reset)                                  | `reset-request-per-address`    | client address | 10 per hour       | every request |
| `credential-recovery` (confirm a reset, inspect or accept an invitation) | `failed-per-address`           | client address | 10 per 15 minutes | failures only |

- Windows are fixed per key, and a counter expires with its window. There is no manual reset.
- There is no burst allowance beyond the window.
- A refused sign-in does no Argon2id work and does not count toward the account lockout. The same generic `429` body is returned for every account.
- A limited reset request still returns the generic "if the account exists…" response, but sends no email.
- The account lockout and two-step lock (BR-SEC-001) remain the primary controls, and also return `429`.

**Approved (D7 P4 and the password-change rule, by the owner on 2026-12-10):** every request is counted per session.

| Policy                                     | Rule                                 | Key     | Limit and window | Counts                                                                         |
| ------------------------------------------ | ------------------------------------ | ------- | ---------------- | ------------------------------------------------------------------------------ |
| `standard-read`                            | `per-session`                        | session | 300 per minute   | every request                                                                  |
| `standard-write`                           | `per-session`                        | session | 60 per minute    | every request                                                                  |
| `upload`                                   | `per-session`                        | session | 30 per hour      | every request                                                                  |
| `export`                                   | `per-session`                        | session | 10 per hour      | every request; the D11 limit of 10 export starts per user per day also applies |
| `credential-recovery` (change my password) | `password-change-failed-per-session` | session | 5 per 15 minutes | wrong current password only                                                    |

All seven policies have `status: approved` in the contract.

## 5. Gaps for later prompts

| Gap                                                                                                                                                         | Owner                                                           |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Notification preferences and background operations have no database tables yet                                                                              | Prompt 07 or 09 adds them                                       |
| Examples rely on records that are not in the database fixtures                                                                                              | Prompt 07 seeders must create them ([EXAMPLES.md](EXAMPLES.md)) |
| Query integration tests, including the billing filters (DB-1)                                                                                               | Prompt 07                                                       |
| The application role can set its own tenant context (DB-10). This contract keeps the tenant out of every request, which narrows but does not close the risk | Prompt 06                                                       |
| Numeric rate limits, file size and type limits, settings minimums, two-step for platform admins                                                             | Prompt 06 (and 17 for storage)                                  |
| Contract tests of handlers against the schema                                                                                                               | Prompt 07, Prompt 18                                            |
| CI running `openapi/scripts/check.sh`                                                                                                                       | Prompt 12                                                       |
| Client fields from PRJ-001 (industry, address, phone, contact) are not in the schema yet                                                                    | Projects slice                                                  |

## 6. Working with the contract

```bash
bash openapi/scripts/bundle.sh   # after editing openapi/src: rebuild openapi.yaml and the client types
bash openapi/scripts/check.sh    # every contract check
```

Edit `openapi/src/`, never `openapi/openapi.yaml` or `packages/api-client/src/generated/`. See [TOOLING.md](TOOLING.md).
