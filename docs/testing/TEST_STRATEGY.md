# Test Strategy

- **Status:** Approved baseline, by the project owner, 2026-12-05
- **Related:** [Engineering quality and TDD policy](../engineering/ENGINEERING_QUALITY_AND_TDD_POLICY.md)

This is the baseline strategy. Prompts 10 and 18 extend it with exact tools, commands, fixtures and CI jobs once the backend and frontend exist. Tool versions are verified and recorded in `.project/technology-baseline.md` when each tool is added.

## Current state

Updated 2026-12-10 (P10/18, IMP-031). The tools below are installed. Their last recorded runs, with commands, environment and results, are in `.project/implementation/IMPLEMENTATION_TEST_EVIDENCE.md` (P10/18 section). Module tests are added slice by slice, test first.

| Area | Tool and version | Where | Command |
| --- | --- | --- | --- |
| SQL behaviour and security | pgTAP-style SQL files, two-connection and concurrency scripts | `db/tests/` | `bash db/scripts/test.sh` |
| Static SQL checks | Node scripts | `db/scripts/check-*.mjs` | `node db/scripts/check-queries.mjs` and the two others |
| Go unit, contract and fuzz-ready tests | `go test` (Go 1.27.4) | `apps/api` | `go test ./...` |
| Go PostgreSQL integration | `go test -tags integration`, pgx v5.11.0, harness `internal/testdb` | `apps/api` | `bash db/scripts/go-test-template.sh`, then `go test -tags integration -timeout 45m ./...` (the payroll package takes about 11 minutes) |
| Provider contracts | Shared suites (`*/…test` packages) run by every fake and adapter | `apps/api/internal/providers` | part of `go test ./...` |
| Web unit and component | Vitest 5.1.2, Testing Library (React 16.3.3, user-event 14.6.14), jsdom 31.0.1, axe-core 4.14.1 | `apps/web/test`, `packages/api-client/test` | `pnpm test` |
| Browser | Playwright 1.65.2, @axe-core/playwright 4.14.1, Chromium | `apps/web/e2e` | `pnpm --filter web test:e2e` |
| API contract | Redocly, contract scripts, breaking-change check | `openapi/` | `bash openapi/scripts/check.sh` |
| Everything, by tier | `scripts/quality.sh` | repository root | `bash scripts/quality.sh fast` or `bash scripts/quality.sh pr` |

The race detector needs cgo, and this machine has no C compiler, so it runs in CI only (KL-29). The CI workflows that run these tiers come in P12.

## Go backend

| Layer         | Approach                                                                            |
| ------------- | ----------------------------------------------------------------------------------- |
| Unit          | Table-driven tests for domain rules, validation, policy decisions and error mapping |
| Integration   | Real PostgreSQL: a fresh database per test on the local PostgreSQL 19 cluster (owner decision 2026-12-05, no Docker). SQL behaviour is not mocked. |
| HTTP and API  | Routing, middleware, sessions, permissions, validation and error contracts          |
| Race detector | `go test -race` on packages with concurrency                                        |
| Static checks | `go vet` on every run                                                               |
| Fuzzing       | Parsers, validators, token and callback handling, file metadata                     |
| Benchmarks    | Expensive queries and hot paths, recorded as baselines rather than hard limits      |

## PostgreSQL

- Migrations apply cleanly to an empty database and to a representative snapshot.
- Constraints and indexes are tested, including uniqueness and foreign keys.
- Transactions roll back correctly on failure.
- Concurrency and locking are tested, for example two requests generating an employee ID at the same time.
- Every query is tested for tenant isolation: one company can never read or change another's data.
- Data integrity covers money precision, dates and time zones, informed by the legacy schema findings.

## Next.js and React

| Check                    | Tool, subject to confirmation at setup time                          |
| ------------------------ | -------------------------------------------------------------------- |
| Type checks              | TypeScript, already in use                                           |
| Lint                     | ESLint, already in use                                               |
| Unit and component tests | Vitest with React Testing Library (installed 2026-12-10)             |
| Interaction tests        | React Testing Library user events, using accessible queries          |
| Accessibility            | Automated axe checks plus a manual keyboard and screen reader review |
| Build                    | `pnpm build`                                                         |

Tests use accessible queries and test behaviour, not implementation details. Themes and breakpoints are covered in component and browser tests.

## API

- The OpenAPI contract is linted and validated, including its examples.
- Handlers are checked against the contract for requests and responses.
- Authentication, authorization and tenant isolation are tested on every endpoint.
- Error responses follow one documented format.
- Breaking changes are detected against the base branch.

## End-to-end

Playwright runs critical workflows in a real browser against seeded test companies:

- Sign-in with email or employee ID and password, and Google sign-in through a local test identity provider. Live Google credentials are never needed in normal CI.
- Permission-based navigation, and direct access attempts that must be denied
- Attempts to access another company's data, which must be denied
- Responsive layouts at mobile, tablet and desktop widths, in light and dark themes
- Loading, error and empty states

The detailed journey list is in Prompt 18.

## Run tiers

| Tier                   | Contents                                                                                           |
| ---------------------- | -------------------------------------------------------------------------------------------------- |
| Local, fast            | Format, lint, type checks, unit and component tests                                                |
| Pull request           | Fast tier, plus integration, contract, migration, security scans and critical Playwright workflows |
| Nightly or pre-release | Full Playwright suite, race detector, longer fuzzing, wider accessibility checks, benchmarks       |
| Release                | Every required suite passing, with no unreviewed skips                                             |

## Browser test conventions

- The suite runs against a production build in six projects: desktop (1440 × 900), tablet (834 × 1112) and mobile (390 × 844), each in light and dark.
- Every page check asserts no console errors, no sideways scrolling, no element past the viewport edge outside an intentional scroll container, and no axe violations for WCAG 2.0, 2.1 and 2.2 A and AA tags.
- jsdom has no layout, so colour contrast is checked in the browser suite only.
- Retries are 0. Trace, screenshot and video (video on a developer machine only) are kept on failure, in `apps/web/test-results` and `apps/web/playwright-report` (both ignored by Git).
- Selectors use roles and labels; a test ID only when nothing accessible fits. No arbitrary sleeps.

### Journeys against the real API

`apps/web/e2e/real-api` runs the journeys against the real Go API.
- **Setup.** The API is served by `TestServeForBrowserTests` over a fresh synthetic database seeded by `apitest.SeedBrowser`. It needs the local test PostgreSQL and its Go test template.
- **Run the whole suite in one invocation,** from `apps/web`: `npx playwright test -c playwright.real-api.config.ts --workers=1`. It is 112 tests and takes about 20 to 25 minutes here. Set `E2E_SKIP_BUILD=1` when the app has not changed since the last `pnpm build`.
- **If memory is short,** run one browser at a time: `--project='desktop-light*'`, then `--project='mobile-dark*'`. Each run starts its own API and database.
- **Projects.** Each browser has three: `<browser>` (most journeys), `<browser>-payroll` (`payroll.spec.ts`) and `<browser>-after-payroll` (journeys that need payroll's saved settings and paid run). The last depends on the payroll project, so filtering to one of those journeys still runs payroll first.
- **Rules for a new journey:**
  - Sign in with accounts of its own, seeded in `SeedBrowser`. The API allows 10 sign-ins per identifier in 15 minutes, so a shared account must not approach 10 per company in one run.
  - Never count sessions or notifications that another journey can make.
  - Name records with the run, so reruns stay distinct.
  - Give a long journey `test.setTimeout(120_000)`, and give server writes 15-second waits. The desktop project is slower under whole-suite load.

## Journey coverage

Prompt 18 lists 15 critical journeys. Each is added with the slice that makes it possible.

- Journeys 1–5 and 12–15 need the API (P07) and the web foundation (P08).
- Journeys 6, 7, 9, 10 and 11, and the timesheet part of journey 8, belong to slices blocked on business rules (IMP-007), so they are blocked too.

Status is tracked in `.project/QUALITY_DASHBOARD.md`.

## Rules

- Report the exact command, environment and result. Never say a test passed unless it ran.
- Do not test unapproved business rules. Mark them as blocked.
- Fix flaky tests at the root. Quarantine only with an owner, an issue and an expiry date.
