# Migration Strategy

- **Date:** 2026-12-05
- **Status:** For review (Prompt 04)
- **Decisions:** [ADR-003](../../.project/decisions/ADR-003-postgresql-version-and-hosting.md) (PostgreSQL 19, amended), [ADR-004](../../.project/decisions/ADR-004-pgx-and-sqlc.md), [ADR-005](../../.project/decisions/ADR-005-migrations.md), [ADR-008](../../.project/decisions/ADR-008-rbac-and-tenant-isolation.md)

This document covers two things: how the new schema changes over time, and how legacy SQL Server data could move into it.

## 1. Schema migrations

### Tooling and layout

| Item                                                       | Location                                                                                     |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Role bootstrap (once per environment, by an administrator) | `db/bootstrap/roles.sql`                                                                     |
| Migrations (goose v3.30.2, SQL)                            | `db/migrations/NNNNN_name.sql`                                                               |
| Queries (sqlc v1.31.1)                                     | `db/queries/<module>.sql`                                                                    |
| Database tests                                             | `db/tests/*.sql`, run by `db/scripts/test.sh`                                                |
| Query checks                                               | `db/scripts/check-sqlc.sh` (type check), `node db/scripts/check-queries.mjs` (tenant filter) |
| Query plans                                                | `db/perf/seed.sql`, `db/perf/explain.sql`, results in `db/perf/results-2026-12-05.txt`       |
| Local server                                               | [LOCAL_DATABASE.md](../development/LOCAL_DATABASE.md) (PostgreSQL 19, no Docker)             |

Queries live in `db/queries` as Prompt 04 specifies, rather than inside each module as ADR-004 first said. sqlc can still generate each module's code into its own package (Prompt 07).

### Roles

| Role             | Used by                             | Row-level security                                                                                                                                                                 |
| ---------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `acube_owner`    | Migrations only. Owns every object. | Bypassed as table owner. Never used by the running app.                                                                                                                            |
| `acube_app`      | API and worker for tenant work      | Enforced. No access to platform tables; cannot change audit records or create tenants.                                                                                             |
| `acube_platform` | Platform administration             | Enforced on tenant tables; sees all tenants. Select, insert and update only, no delete anywhere. Must set `app.tenant_id` explicitly to touch a tenant's data, in an audited path. |

`db/bootstrap/roles.sql` enforces `NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB` on every run and fails if any of the three roles is a member of another role, because membership in `acube_owner` would let a runtime role bypass row-level security.

Functions that must work before a tenant is known (`app.find_sign_in_account`, `find_session`, `find_external_identity`, `find_invitation`, `find_password_reset`) are `SECURITY DEFINER`, owned by `acube_owner`, have a fixed `search_path`, and return only the columns sign-in needs.

### Rules for every migration

1. **Forward only in shared environments.** Down sections exist and are tested (`db/scripts/test.sh` runs up, reset to zero, up, and checks nothing is left behind), but production recovery is a forward fix or a restore, never a down migration that loses data.
2. **Expand, migrate, contract.** Add new columns or tables first; deploy code that writes both; backfill in batches; switch reads; remove the old structure in a later release.
3. **No locks that stall traffic.** Create indexes on large tables with `CREATE INDEX CONCURRENTLY` in their own migration with `-- +goose NO TRANSACTION`. Add constraints as `NOT VALID`, then `VALIDATE CONSTRAINT` separately. Set `lock_timeout` for DDL in production runs.
4. **Every tenant table:** `tenant_id NOT NULL`, `UNIQUE (tenant_id, id)`, composite foreign keys, and `SELECT app.apply_tenant_policy('<table>')`. `db/tests/01_schema_rules.sql` fails if any of these is missing.
5. **Types:** `timestamptz` for instants, `date` for business dates, `numeric` for money and hours. The schema test fails on floating-point columns.
6. **No business rule in a migration** unless it is approved in `.project/BUSINESS_RULE_DECISIONS.md`.
7. **Payroll and statutory values** go into effective-dated configuration rows with source and approval metadata, entered by authorised users after expert verification. Never as constants in migrations or code.

### Running migrations

| Environment            | How                                                                                                                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Local and tests        | `db/scripts/test.sh` (fresh `acube_test` database every run)                                                                                                                                     |
| Staging and production | Separate, authorised step before the deploy (`api migrate` from Prompt 07, as `acube_owner`), never on application start-up. Production needs the owner's explicit authorisation (`prompts/00`). |

**Preflight before a production migration:** a recent backup and a tested restore point; `goose status` matches the release; the migration has run on a staging copy of production-sized data; lock and duration estimates recorded. **Afterwards:** `goose status`, the schema rules test against the migrated database, and application smoke checks.

## 2. Legacy data migration (planned, blocked)

Legacy migration is slice 20 in the roadmap and is blocked by BR-REF-003 (data export and profiling), BR-MIG-001 (what to migrate) and BR-DATA-002 (Aadhaar). The detail is in [LEGACY_MIGRATION_ASSESSMENT.md](../../.project/LEGACY_MIGRATION_ASSESSMENT.md) and [LEGACY_MAPPING.md](LEGACY_MAPPING.md). The approach:

1. **Extract** a read-only export of the SQL Server database into a separate staging schema (`legacy_raw`) in a non-production PostgreSQL. Never into application tables directly.
2. **Profile** with the assessment's queries P-1 to P-6: text date formats, duplicate employee codes and emails, orphaned references, company ownership gaps, non-Unicode name damage (R-18), float amounts.
3. **Transform** in versioned SQL or Go scripts, one target table at a time, with a mapping table from every legacy key to the new UUID (`legacy_id_map`). Stored procedures are not translated (prompt rule).
4. **Load** through the same constraints as production. A row that fails a constraint goes to a rejection report, never forced in.
5. **Reconcile:** row counts per company and table; employee-level checks for codes, joining dates and bank details; totals per employee and month for any archived amounts.
6. **Rehearse** the full run on a copy at least twice, timed, before a cut-over date is set. Passwords are never migrated (MIG-001); users set new ones or sign in with Google.

Legacy employee codes that do not match the approved `PREFIX-000000` format cannot load until the open part of BR-HR-001 (whether migrated employees keep their codes) is decided.
