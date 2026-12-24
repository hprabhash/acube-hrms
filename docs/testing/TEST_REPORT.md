# Test report

Final verification before owner-led acceptance testing, run on 2026-12-19 and 2026-12-20 on the development laptop (Windows 11, PostgreSQL 19 on port 54329). Branch `security/threat-model`, at or after commit `956c8b1`. Every result below is from a run in this session; nothing is assumed.

## Checkpoint 2026-12-25 (final pre-demo, after D-61 and the all-branch scope sweep; migrations through 00249)

| Gate | Command | Result |
| --- | --- | --- |
| Database tests | `bash db/scripts/test.sh` | 262 files plus the 100-way concurrency check. One failure: test 16's audit allowlist pin missed 00249's `staffing.*` actions. Updated with a comment (0730886c); it passes alone |
| Go: unit and integration | `go test -tags integration -count=1 -p 1 ./...` (in `apps/api`), one run | 69 packages passed, 2 failed on test faults. `contract`: the idempotent-operation pin missed `createStaffingRequest`. `leave`: `TestLeaveNoticeAndDocuments` picked Monday on a Friday, three days out and so not short notice. Both fixed (d7526bdb); both packages pass |
| Go: vet and format | `go vet`, `gofmt -l` | Clean |
| Web: unit and component | `npx vitest run --maxWorkers=2` (in `apps/web`) | 257 files, 2,128 tests passed |
| Web: types and lint | `npx tsc --noEmit -p .`, `npx eslint .` | Clean (ESLint checks only JavaScript files, KL-102) |
| Browser tests, mock API | `npx playwright test --project=desktop-light --project=mobile-light --workers=1` | The single run was stopped by low memory after 170 passes (not a product failure). Rerun in six batches: 473 passed, 13 skipped by design, 0 failed |
| Contract and catalogue | `bash openapi/scripts/check.sh`; `check-audit-actions`, `check-queries`, `check-permission-codes`, `check-down-guards`, `check-sqlc`; the data dictionary test | All passed |
| Browser tests, real API | `npx playwright test -c playwright.real-api.config.ts` in three batches (the payroll specs with the three that depend on them), desktop-light and mobile-dark | First run: 106 passed, 18 failed. The 18 were nine journeys, each failing on both browsers. All were stale expectations of deliberate changes since their last run on 20 Dec, not product faults: labels that now match a second, newer field (exact matches fix them), the welcome page after an invitation (Z-51f), grade pay bands kept by payroll (Z-41b), locked settings shown read-only (Z-52e), attrition by branch (Z-51h) and the arrear ECR format. Updated so each stays as strict as before; the nine reran: 32 passed, 0 failed |

The full Go suite ran before one late change: Asha manages the internal demo project (5819d4bd). The two packages that use it, `projects` and `apitest`, were rerun afterwards and passed.

## Checkpoint 2026-12-24 (after D-52, IMP-387 and 00247; migrations through 00247)

| Gate | Command | Result |
| --- | --- | --- |
| Database tests | `bash db/scripts/test.sh` | ALL DATABASE TESTS PASSED: 260 files plus the 100-way concurrency check |
| Go: unit and integration | `go test -tags integration -count=1 -p 1 -timeout 180m ./...` (in `apps/api`), one run | 72 of 73 packages passed. `activity` failed on a stale pin: the policy-area list missed D-52's `ip_allowlist`. Updated with a comment (d3ed730a), it passes |
| Go: vet and format | `go vet ./...`, `gofmt -l .` | Clean |
| Web: unit and component | `npx vitest run --maxWorkers=2` (in `apps/web`) | 256 files, 2,118 tests passed |
| Browser tests, mock API | `npx playwright test --project=desktop-light --project=mobile-light --workers=1`, one run | 471 passed, 13 skipped by design, 0 failed (29.8 min) |
| Contract and catalogue | `bash openapi/scripts/check.sh`; `check-audit-actions`, `check-queries`, `check-permission-codes`, `check-down-guards`, `check-sqlc`; the data dictionary test | All passed |
| Performance | `TestOperationalReportPerformance` (tag `perf`) | See PERFORMANCE_REPORT.md: within 300 ms except year ranges and the all-branch utilisation month (KL-180) |

The real-API journeys were not rerun in this checkpoint.

## Checkpoint 2026-12-23 (cp22b and cp23, after Z-91c, Z-52c, Z-52e and Z-52d; migrations through 00230)

| Gate | Command | Result |
| --- | --- | --- |
| Database tests | `bash db/scripts/test.sh` (clean run, cp22b, at 00228) | ALL DATABASE TESTS PASSED: 254 files plus the 100-way concurrency check. Tests 243 and 244 (00229, 00230) were then run alone, red and then green |
| Go: vet | `go vet -tags integration ./...` (in `apps/api`) | OK |
| Go: unit and integration | `go test -tags integration -count=1 -p 1 ./...` in package batches | Every package with tests passed. The first batch was cut off by my own 590 s limit (exit 143), and authn and payroll hit Go's default 10-minute package timeout under memory pressure. All three were rerun with `-timeout 45m` and passed; no assertion failed |
| Web: unit and component | `npx vitest run` (in `apps/web`) | 241 files, 2,042 tests passed |
| Web: types and lint | `npx tsc --noEmit -p .`, `npm run lint` | Clean |
| Browser tests, mock API | `npx playwright test --project=desktop-light --project=mobile-light --workers=1` | The single full run was stopped by low memory ("Target crashed" and "worker process exited", not product failures). Rerun in six batches of ten spec files: 447 passed, 13 skipped by design, 0 failed |
| Contract | `bash openapi/scripts/check.sh` (after Z-91c) | ALL CONTRACT CHECKS PASSED |

The owner's tiered test plan of 2026-12-20 applies: the browser tests run at desktop-light and mobile-light only. The real-API journeys were not rerun in this checkpoint.

## Summary (2026-12-19 and 2026-12-20)

| Gate | Command (from the repository root unless stated) | Result |
| --- | --- | --- |
| Database tests | `bash db/scripts/test.sh` | ALL DATABASE TESTS PASSED (every file in `db/tests`, through test 126) |
| Go: vet | `go vet ./...` and `go vet -tags integration ./...` (in `apps/api`) | OK |
| Go: unit and integration | `go test -tags integration -count=1 -p 2 ./...` (in `apps/api`) | 64 packages ok, none failed |
| CI-only checks | `node db/scripts/check-queries.mjs`, `check-permission-codes.mjs`, `check-audit-actions.mjs`, `bash db/scripts/check-sqlc.sh` | All PASS |
| Contract | `bash openapi/scripts/check.sh` | ALL CONTRACT CHECKS PASSED |
| Web: unit and component | `npx vitest run` (in `apps/web`) | 151 files, 1,549 tests passed |
| Web: types and lint | `npx tsc --noEmit`, `pnpm run lint` (in `apps/web`) | Clean |
| Browser tests, mock API | `npx playwright test` in 7 batches of 7 files, 2 workers (in `apps/web`) | 1,064 passed, 16 skipped by design, 0 failed |
| Browser tests, real API | `npx playwright test -c playwright.real-api.config.ts` in 3 batches (in `apps/web`) | 118 passed, 0 failed |
| API performance (NFR-04b) | `go test -tags "integration perf" -run TestPerformance ./internal/perf/` (in `apps/api`) | 30 operations, all within target (`PERFORMANCE_REPORT.md`) |
| Page experience (NFR-04a) | `E2E_VITALS=1 npx playwright test e2e/perf-vitals.spec.ts --workers=1` (in `apps/web`) | 24 of 24 within target |

The browser suites run at six sizes and themes each: desktop, tablet and phone, in light and dark. Every page is also checked for axe accessibility violations and for content past the screen edge.

## What failed along the way, and why

- **Running the full mock browser suite at once:** with three workers the laptop ran out of memory. Browsers crashed ("Target crashed") at test 238 of 1,104, and the run was stopped. These were not product failures. The suite was then run in batches with two workers.
- **Stale test selectors, found by these runs:** these were test faults, not product faults. Each fix keeps the test as strict as before.
  - Three specs looked for the "Person" field by a partial label, which since IMP-215 also matches "Find a person". They now match the label exactly.
  - One spec counted sign-out buttons with a pattern that also matches "Sign out all other sessions". It now matches a session's own button.
- **Performance:** the measurement found four HR lists over target, and the phone dashboard shifting as it loaded. Both were fixed (IMP-225) before the figures above.
- **Defects found by the open-issues triage and fixed test-first:**
  - KL-121 (IMP-226): a closed month's off-cycle payroll used today's settings.
  - KL-127 (IMP-227): a correction left a confirmed loss-of-pay day counting.
  - KL-56 (IMP-228): password-reset timing.

## What these tests do not cover

- **Statutory and HR values:** these are provisional defaults until the owner approves them. The tests check that the product applies the values configured, not that the values are legally right.
- **Production:** no deployment, backup restore, load test on production hardware, or penetration test was run. See the operator rows of `UNRESOLVED_ISSUES.md`.
- **Outside services:** Google sign-in and email delivery run against local stand-ins.
- **Open items:** `UNRESOLVED_ISSUES.md` lists every open item. None is critical or high.

## Related reports

- **Requirement coverage:** `docs/testing/TRACEABILITY_REPORT.md`.
- **Open issues:** `docs/testing/UNRESOLVED_ISSUES.md`.
- **Performance:** `docs/testing/PERFORMANCE_REPORT.md`.
- **Acceptance checklist:** `docs/testing/OWNER_ACCEPTANCE_GUIDE.md`.
- **Evidence per unit:** `.project/implementation/IMPLEMENTATION_TEST_EVIDENCE.md`.
