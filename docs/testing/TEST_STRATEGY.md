# Test Strategy

- **Status:** Proposed baseline, awaiting the project owner's approval
- **Related:** [Engineering quality and TDD policy](../engineering/ENGINEERING_QUALITY_AND_TDD_POLICY.md)

This is the baseline strategy. Prompts 10 and 18 extend it with exact tools, commands, fixtures and CI jobs once the backend and frontend exist. Tool versions are verified and recorded in `.project/technology-baseline.md` when each tool is added.

## Current state

There are no automated tests yet. `apps/web` is still the starter app, and there is no Go backend or database. Nothing below has been installed.

## Go backend

| Layer         | Approach                                                                            |
| ------------- | ----------------------------------------------------------------------------------- |
| Unit          | Table-driven tests for domain rules, validation, policy decisions and error mapping |
| Integration   | Real PostgreSQL in a disposable container. SQL behaviour is not mocked.             |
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
| Unit and component tests | Vitest with React Testing Library                                    |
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

## Rules

- Report the exact command, environment and result. Never say a test passed unless it ran.
- Do not test unapproved business rules. Mark them as blocked.
- Fix flaky tests at the root. Quarantine only with an owner, an issue and an expiry date.
