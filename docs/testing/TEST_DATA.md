# Test Data

- **Status:** Implemented for the database and Go integration tiers (P10/18, 2026-12-10). Browser journeys get seeded companies as their slices land.
- **Related:** [Test strategy](TEST_STRATEGY.md), [Local database](../development/LOCAL_DATABASE.md)

All test data is synthetic. No real person, company, email address, phone number or identity number appears in any fixture, and production data is never copied into a test environment.

## Databases

Tests run only against the local PostgreSQL 19 cluster on `localhost:54329` (owner decision 2026-12-05: native PostgreSQL, no Docker). Every destructive step is behind a guard that checks the database name, a loopback host, port 54329, and what the server itself reports: a loopback address, version 19 or later, and the documented data directory. Anything it cannot verify fails closed.

| Database | Owner | Built by | Contents | Lifetime |
| --- | --- | --- | --- | --- |
| `acube_test` | SQL suite | `db/scripts/test.sh` | Migrations up, down and up | Recreated each run |
| `acube_test_run` | SQL suite | `db/scripts/test.sh` | Copy of `acube_test` plus fixtures, one per SQL test file | Recreated per file |
| `acube_test_go_template` | Go integration | `db/scripts/go-test-template.sh` | Roles, database privileges, every migration, fixtures; marked as a template | Rebuilt by the script; rebuild after any migration or fixture change |
| `acube_test_go_<16 hex>` | One Go test | `testdb.New(t)` | Copy of the Go template, database privileges re-applied | Dropped when the test ends |
| `acube_attack_baseline` | Attack baseline | `db/security/run-attack-baseline.sh` | Attack checks | Recreated per run |

The two runners use different prefixes, so neither can drop the other's databases. The Go guard (`apps/api/internal/testdb`) accepts only `acube_test_go_*`.

## Fixtures

`db/tests/_fixtures.sql` holds the shared fixtures, committed to the copied databases:

| Item | Tenant A | Tenant B |
| --- | --- | --- |
| Company ID | `00000000-0000-7000-8000-00000000000a` | `00000000-0000-7000-8000-00000000000b` |
| Name, slug, employee prefix | Tenant A Pvt Ltd, `tenant-a`, `ATS` | Tenant B Pvt Ltd, `tenant-b`, `TBX` |
| User | `…a1`, `Asha@tenant-a.example` (mixed case on purpose) | `…b1`, `bala@tenant-b.example` |
| Employee | `…a5`, `ATS-000001` | `…b5`, `TBX-000001` |
| Session token | 64 × `a` | 64 × `b` |

The organisation rows (branch, department, designation), password credentials and an external identity complete the set. Addresses use the reserved `.example` domain. IDs are fixed UUIDs, so failures are easy to read.

Test files add what they need inside their own transaction or copy, for example security parameters with synthetic values. `app.security_parameters` ships empty (IMP-005), so a test that needs a lifetime or limit inserts its own value. That value is not an approved business number.

Further helpers:

- `db/tests/_assertions.sql` and `_assertions_fns.sql`: signed authentication assertions, built with a synthetic test key.
- `db/tests/_mailer_key.sql`: a synthetic public key for the mailer key store.

## Go integration tests

- Build tag `integration`: `go test -tags integration ./...` in `apps/api`.
- Prerequisites: the local cluster is running (`db/scripts/local-db.sh start`), and `db/scripts/go-test-template.sh` has been run since the last migration change.
- A missing template is a failure with instructions, never a skip.
- The password comes from the libpq password file (`%APPDATA%\postgresql\pgpass.conf`), never from code or the environment.
- Sessions log in as the local superuser and run as the requested role (`options=-c role=…`), as the SQL suite does. Every new pooled connection checks `current_user`, so a test cannot run as the superuser by mistake. Tests must not issue `RESET ROLE` or `SET ROLE` (KL-30).

## Browser tests

- Playwright runs against a production build (`next build && next start`) on port 3100, or against `E2E_BASE_URL` when it is set.
- Until the API exists, the browser suite has no seeded data. Each module journey adds its seeded company through the API's own setup path, with local fake providers (P17): the test identity provider, the fake email sender and the local storage adapter.
- Live Google, email or storage credentials are never needed in normal runs.

## Rules

- Synthetic data only. Use the `.example` domain for email addresses and obviously fake names.
- Never weaken or delete a fixture to make a test pass. Change it in a reviewed change, and update every test that depends on it.
- Never point a test at a database the guard has not verified.
