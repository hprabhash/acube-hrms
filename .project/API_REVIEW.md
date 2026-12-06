# API Contract Review (Prompt 05)

- **Date:** 2026-12-06
- **Branch:** `api/openapi-contract`, from `develop` at `cdad490` (Prompt 04 merge)
- **Status:** Approved by the project owner on 2026-12-06. Committed and pushed on `api/openapi-contract`; not merged.

## What was built

The OpenAPI 3.1.1 contract for the approved foundation and project functionality: 95 operations, source in `openapi/src/`, canonical bundle `openapi/openapi.yaml`. The generated client is `@acube/api-client`. Documents are in `docs/api/`. No Go handler or UI was written.

## Test-first evidence

| Step                                                                                                                    | Result                                                                                                                                          |
| ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Contract checks written before the contract; `check.sh`, Go generation and breaking-change scripts run with no contract | Failed as expected ("contract source not found")                                                                                                |
| ACUBE rule self-test against `openapi/scripts/fixtures/bad-contract.json`                                               | Every rule fires; 22 rules at the end. The CSRF, example-ID and billing-permission rules were each added to the fixture first and shown failing |
| TypeScript isolation check with 5.9.3 declared temporarily in `packages/ui`                                             | Failed as expected, then restored                                                                                                               |
| oapi-codegen on an OpenAPI 3.1 test spec in a temporary Go module, before writing the contract                          | Generated and compiled (nullable type arrays, `const`, discriminated `oneOf`, cookie security)                                                  |
| Broken example (number where a decimal string is required) in a temporary copy                                          | Redocly rejected it                                                                                                                             |
| TypeScript 7 usage check of the generated client                                                                        | Found that the generator made defaulted request fields required (for example `billable`); fixed with `defaultNonNullable: false`                |

## Final results (2026-12-06)

| Check                                                                                                                                                                                                                                      | Result                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| ACUBE contract rules (authorization, public allowlist, CSRF, tenant context, billing fields and permissions, reserved modules, identifiers, errors, concurrency, idempotency, rate-limit policies without numbers, examples from fixtures) | Pass: 95 operations                                                  |
| Redocly `recommended-strict` lint with example validation                                                                                                                                                                                  | Pass                                                                 |
| Bundle reproducible                                                                                                                                                                                                                        | Pass                                                                 |
| Generated types match the contract                                                                                                                                                                                                         | Pass                                                                 |
| `@acube/api-client` type check with TypeScript 7, including deliberate errors (no `hourlyRate` on projects, only approved statuses, no `tenantId` parameter)                                                                               | Pass                                                                 |
| TypeScript isolation (5.9.3 only for generation in `@acube/api-client`)                                                                                                                                                                    | Pass                                                                 |
| oapi-codegen v2.9.0 strict server for all 95 operations, built and vetted                                                                                                                                                                  | Pass                                                                 |
| oasdiff self-test (removed path reported) and baseline                                                                                                                                                                                     | Pass; this is the first version                                      |
| Temporary Next.js consumer page: `next typegen`, TypeScript 7 check, production build                                                                                                                                                      | Pass; page and dependency removed, `apps/web` and lockfile unchanged |
| Workspace build, type check, lint, formatting; database tests                                                                                                                                                                              | Pass                                                                 |

## Codex review (read-only)

1. **High, fixed:** the billing check verified where rate fields appear but not which permission guards them. A rule now requires `projects.billing.view` for reads and `projects.billing.manage` for writes on every billing path and every operation carrying rate fields, with a self-test case.
2. Re-review: approve, no material findings.

## Risks and open items

| ID    | Item                                                                                                                                                                                                            | Next step                                               |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| API-1 | No handler enforces anything yet; the contract is a specification                                                                                                                                               | Prompt 07, with contract tests (Prompt 18)              |
| API-2 | DB-10 stays open: the contract keeps the tenant out of requests, but the database still trusts the application role                                                                                             | Prompt 06                                               |
| API-3 | DB-1 stays with Prompt 07 (query integration tests, including the billing filters)                                                                                                                              | Prompt 07                                               |
| API-4 | Notification preferences and background operations have no tables yet                                                                                                                                           | Prompt 07 or 09                                         |
| API-5 | Example-only records must be created by the Prompt 07 seeders (`docs/api/EXAMPLES.md`)                                                                                                                          | Prompt 07                                               |
| API-6 | Numeric rate limits, file limits, settings minimums and platform-admin two-step are undecided                                                                                                                   | Prompt 06                                               |
| API-7 | Billing defaults approved 2026-12-06 (BR-PRJ-001): `finance_viewer` views, `org_admin` views and manages; organizations can change them. The contract only names permission codes; no handler enforces them yet | Prompt 07 (see the obligations in ROADMAP.md section 4) |
| API-8 | TypeScript 5.9.3 pinned for generation (R-23), with removal criteria                                                                                                                                            | When `openapi-typescript` supports TypeScript 7         |
| API-9 | CI does not run the checks yet (R-14)                                                                                                                                                                           | Prompt 12                                               |
