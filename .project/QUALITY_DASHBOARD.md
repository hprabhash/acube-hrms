# Quality Dashboard

- **Updated:** 2026-12-10 (P10/18)
- **Source of truth for results:** `.project/implementation/IMPLEMENTATION_TEST_EVIDENCE.md`. This page summarises; it never claims a run that the evidence file does not record.
- **Last full run:** `bash scripts/quality.sh pr`, 2026-12-10, `ALL PR CHECKS PASSED` (exit 0); fast tier and Go integration re-run after CX-P1018-1, both passing.
- **How to reproduce:** `bash scripts/quality.sh fast`, or `bash scripts/quality.sh pr` for the pull-request tier (`docs/testing/TEST_STRATEGY.md`).

## Gates

| Gate | Tier | Command | Last local result | In CI |
| --- | --- | --- | --- | --- |
| Go format and vet | Fast | `gofmt -l`, `go vet` (both build tags) | Pass, 2026-12-10 | In `ci.yml`; not run yet (KL-33) |
| Go unit and provider contract tests | Fast | `go test ./...` | Pass, 2026-12-10 | In `ci.yml`; not run yet (KL-33) |
| Lint, all packages | Fast | `pnpm lint` | Pass, 2026-12-10 | In `ci.yml`; not run yet (KL-33) |
| Type checks | Fast | `pnpm check-types` | Pass, 2026-12-10 | In `ci.yml`; not run yet (KL-33) |
| Web unit and component tests | Fast | `pnpm test` | Pass, 2026-12-10 | In `ci.yml`; not run yet (KL-33) |
| SQL behaviour and security suite | PR | `db/scripts/test.sh` | Pass, 2026-12-10 (35 files) | In `ci.yml`; not run yet (KL-33) |
| Static SQL checks | PR | `db/scripts/check-*.mjs` | Pass, 2026-12-10 | In `ci.yml`; not run yet (KL-33) |
| Go PostgreSQL integration | PR | `go test -tags integration ./...` | Pass, 2026-12-10 | In `ci.yml`; not run yet (KL-33) |
| API contract and breaking-change check | PR | `openapi/scripts/check.sh` | Pass, 2026-12-10 | In `ci.yml`; not run yet (KL-33) |
| Production build | PR | `pnpm build` | Pass, 2026-12-10 | In `ci.yml`; not run yet (KL-33) |
| Playwright smoke (6 projects, axe) | PR | `pnpm --filter web test:e2e` | Pass, 2026-12-10 | In `ci.yml`; not run yet (KL-33) |
| Secret, dependency and SAST scans | PR | `.github/workflows/security.yml` | **Not run** (KL-26) | Written, never run |
| Go race detector | Nightly | `go test -race ./...` | **Not run**: no cgo locally (KL-29) | In `ci.yml`; not run yet (KL-33) |
| Fuzz and benchmarks | Nightly | `go test -fuzz`, `go test -bench` | No targets yet (they arrive with parsers and hot paths in P07) | Not yet |

## Coverage priorities

Coverage is measured by what is proven, not by a percentage. In order:

1. Authorization and tenant isolation.
2. Approvals.
3. Payroll and financial invariants (blocked until rules are approved).

| Area | Proven by | State |
| --- | --- | --- |
| Tenant isolation, delegation, approvals, recovery, containment, suspension (database) | 35 SQL test files, two-connection races, 100-way concurrency, mutation rounds per unit | Strong (P06-D) |
| Provider contracts | 6 suites, fakes, `storagelocal`, 2 mutation rounds | Strong (P17) |
| Test harnesses | Guard, resolver and harness tests; mutants M1–M6, L1–L5 (IMP-031) | Strong |
| API client (CSRF, credentials, problem detection) | 13 Vitest tests, mutation round | Strong |
| Go HTTP handlers, middleware, sessions | — | Not started (P07) |
| Web screens and journeys | — | Not started (P08 and slices) |

## Critical journeys (Prompt 18)

| # | Journey | State |
| --- | --- | --- |
| 1 | Sign-in, portal landing, Google sign-in with the test OIDC provider, bad or replayed state | Not started (P07, P08) |
| 2 | Platform admin creates a company and branch, invites, acceptance | Not started |
| 3 | Multiple roles, navigation, direct unauthorized access denied | Not started |
| 4 | Cross-tenant read, update and delete denied | Database level done (test 02 and others); browser level not started |
| 5 | Employee onboarding and profile update | Not started |
| 6 | Attendance | **Blocked** (IMP-007) |
| 7 | Leave | **Blocked** (IMP-007) |
| 8 | Client and project assignment; timesheets | Projects not started; timesheets **Blocked** (IMP-007) |
| 9 | Assets | **Blocked** (IMP-007) |
| 10 | Payroll preview | **Blocked** (IMP-007) |
| 11 | Tax declaration, loans | **Blocked** (IMP-007) |
| 12 | Notifications and email delivery state (fake provider) | Not started (P09) |
| 13 | Upload and download authorization, cross-tenant denial | Not started (needs D8 limits, KL-27) |
| 14 | Audit history visibility | Database level done (tests 12, 16, 17); browser level not started |
| 15 | Responsive portal in light and dark | Harness done (6-project smoke); journeys not started |

## Quarantine

None. A quarantined test needs an owner, an issue and an expiry date, and is listed here.

## Update 2026-12-10: P07-F Go backend foundation

| Gate | Status | Evidence |
| --- | --- | --- |
| Go unit tests (`go test ./...`) | Pass | all packages `ok` |
| Go integration (`-tags integration`) | Pass | tenant layer, testdb, identity Go-to-SQL, shared rate-limit counters |
| Database suite (`db/scripts/test.sh`) | Pass | `ALL DATABASE TESTS PASSED`, including test 36 and the 00010 Down guard |
| Contract suite (`openapi/scripts/check.sh`) | Pass | 24 rules; embedded contract and generated Go code current; no breaking change against `develop` |
| Fast gate (`scripts/quality.sh fast`) | Pass | `ALL FAST CHECKS PASSED` |
| Mutation rounds | Pass | every surviving mutant was either fixed by a stronger test or showed dead code, which was removed (IMP-034 to IMP-040) |
| Independent review | Pass | Codex CX-P07F-1 (3 fixed), CX-P07F-2 (none) |
| CI on GitHub | **Not run** | KL-33 (no push authorised; actionlint not run) |
| Race detector | **Not run locally** | needs cgo; the CI `go` job runs `-race` |
