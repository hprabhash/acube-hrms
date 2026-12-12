# Retrospective specification and testing baseline (2026-12-12)

This is the evidence-based baseline the owner asked for before implementation continues under Spec-Driven and Test-Driven Development ("This is an already active implementation… First establish an evidence-based retrospective specification and testing baseline"). It keeps every existing piece of work. It changes no approved requirement, business rule or security control.

## Sources

- The specification is the frozen SRS v16 and design r5, plus the owner decisions in `.project/BUSINESS_RULE_DECISIONS.md` and the implementation decisions IMP-001 to IMP-082. Requirement IDs and acceptance criteria are those of `REQUIREMENTS_IMPLEMENTATION_MATRIX.csv`. This baseline adds no requirements.
- The evidence is the code, the tests and the test evidence in `IMPLEMENTATION_TEST_EVIDENCE.md`. A row counts as implemented only where a named test exercises its acceptance criteria.
- The evidence sweep (2026-12-12) checked about 60 rows whose matrix status was stale against the code and tests. It changed 32 rows; the "Evidence sweep" note in each row gives the tests found and the gaps left. Rows that already carried a specific "Partial: …" label kept it. SEC-001 moved from "In place for built modules" to "Partly implemented": the criteria ask for cross-tenant read, update, delete and export tests per module, and the asset, timesheet, report, leave and attendance tests have none.

## Fresh gate results (2026-12-12, this branch, local)

| Gate | Result |
| --- | --- |
| Database (`db/scripts/test.sh`) | 59 of 59 files, plus the two-connection and concurrency checks |
| Go (`go test -tags integration -p 2 ./...`) | all 42 packages ok |
| Contract (`openapi/scripts/check.sh`, codegen check, audit-action check) | pass; 182 operations |
| Web unit and component (`vitest run`) | 496 pass |
| Types (`tsc --noEmit`) | clean |
| Lint (`eslint --max-warnings 0 .`) | passes, but checks no TypeScript (KL-102; the fix needs a dev dependency, which needs approval) |
| Layout and accessibility (Playwright, 3 sizes × 2 themes, axe WCAG 2.2 AA) | every `*-pages.spec.ts` run for its unit; payroll and payroll setup 12 of 12 each on 2026-12-12 |
| Real-API journeys | run per unit; no payroll journey yet (the seed has no payroll data, KL-101) |

## Status of the 164 requirements

| Status | Rows |
| --- | --- |
| Implemented, tested | 54 |
| Partly implemented | 45 |
| Blocked on business rules in the matrix | 37 |
| Not started | 23 |
| Excluded, deferred or superseded | 5 |

By module (implemented / partly / not started / blocked / excluded):

| Module | Impl. | Partly | Not started | Blocked | Excl. |
| --- | --- | --- | --- | --- | --- |
| PLAT | 1 | 2 | 2 | 1 | 0 |
| AUTH | 11 | 2 | 2 | 0 | 1 |
| ORG | 0 | 5 | 2 | 1 | 0 |
| RBAC | 4 | 2 | 0 | 0 | 0 |
| HR | 3 | 5 | 4 | 4 | 0 |
| PORT | 2 | 2 | 0 | 1 | 0 |
| APR | 1 | 3 | 0 | 2 | 0 |
| ATT | 3 | 0 | 0 | 4 | 0 |
| LVE | 2 | 4 | 0 | 1 | 0 |
| PRJ | 4 | 1 | 2 | 1 | 0 |
| TIME | 6 | 0 | 1 | 1 | 0 |
| AST | 4 | 1 | 1 | 1 | 0 |
| PAY | 6 | 1 | 0 | 5 | 1 |
| TAX | 0 | 0 | 0 | 3 | 0 |
| LOAN | 0 | 0 | 0 | 4 | 0 |
| CLM | 0 | 0 | 0 | 1 | 0 |
| NOTIF | 1 | 3 | 0 | 0 | 1 |
| AUD | 0 | 1 | 0 | 1 | 0 |
| RPT | 2 | 1 | 1 | 0 | 0 |
| ADM | 0 | 2 | 1 | 2 | 0 |
| HELP, PERF, LRN | 0 | 0 | 3 | 0 | 0 |
| SEC | 2 | 4 | 0 | 1 | 0 |
| MIG | 0 | 0 | 2 | 2 | 0 |
| SCOPE | 0 | 0 | 1 | 0 | 2 |
| NFR | 2 | 6 | 1 | 1 | 0 |

"Blocked" rows wait for a business rule the owner has not decided. Under the owner's directives of 2026-12-12, they are built on documented, configurable, versioned provisional defaults, with the open decision named. They are never presented as approved or compliant.

## Testing baseline: what the tests do and do not prove

1. **Tenant isolation.** RLS on every tenant table is proved by the schema rules (`db/tests/01`) and isolation tests (`02`), plus per-company Go tests for the early modules. The per-module cross-tenant tests SEC-001 asks for are missing for assets, timesheets, reports, leave and attendance. They are the next security work.
2. **Authorization.** Every guarded operation declares 403 in the contract. Integration tests cover denial for each module built since IMP-059. Endpoint-by-endpoint coverage is not exhaustively verified (SEC-002 note).
3. **Payroll.** The statutory engine and run computation are covered by unit tests in integer paise. Historical reproducibility rests on versioned rule sets and runs that lock on approval. Every rate is a provisional default (`PAYROLL_STATUTORY_SOURCES.md`); no compliance is claimed.
4. **UI.** Component tests with axe, plus layout specs at 1440, 834 and 390 px in light and dark. NFR-002 names 768 and 1280 px, which are not yet run.
5. **TDD record.** Units before IMP-081 were tested as recorded in the evidence file. IMP-081's component tests were written after the screens (recorded deviation, mitigated by mutation checks). From IMP-082 on, tests are written and run failing first.

## Known gaps carried forward

The gap notes in the matrix rows, `KNOWN_LIMITATIONS.md` (KL-1 to KL-102) and the open decisions in `.project/BUSINESS_RULE_DECISIONS.md` are the unresolved issues register this baseline starts from.
