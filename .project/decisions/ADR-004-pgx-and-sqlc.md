# ADR-004: Database access with pgx and sqlc

- **Date:** 2026-12-05
- **Status:** Accepted by the project owner, 2026-12-05
- **Deciders:** Project owner

## Amendment, 2026-12-05

Prompt 04 places queries in `db/queries/<module>.sql` instead of each module's `store/queries.sql`. sqlc still generates each module's code into its own package (Prompt 07). The CI check that every tenant query filters by `tenant_id` is `db/scripts/check-queries.mjs`.

## Context

The schema is new (no stored procedures are carried over, per `prompts/04`). Money must use exact types. Every query must carry the tenant filter, and reviewers must be able to see the SQL.

## Options

1. **pgx v5 with sqlc**: hand-written SQL, generated type-safe Go. pgx v5.11.0 (2026-09-07); sqlc v1.31.1 (2026-04-22, repository active on 2026-12-01).
2. **An ORM** (GORM, ent, Bun).
3. **pgx with hand-written scanning**, or sqlx.

## Decision

Option 1. `pgx/v5` with `pgxpool` as the driver and pool; sqlc generates query code per module. Each module's queries live in its own `store/queries.sql`.

## Rationale

- The SQL is visible in review, so a missing `tenant_id` condition can be seen and linted.
- Generated code is type-checked against the schema at build time.
- pgx supports PostgreSQL types directly, including `numeric`, arrays, `jsonb` and `COPY`.

## Consequences

- Dynamic filters (report search, list filtering) need either several queries or a small, reviewed query builder in the store layer. No string concatenation of user input.
- sqlc's own release pace is slow; pin the version and keep generated code committed so builds do not depend on sqlc being installed.
- Money uses `numeric` in the database and a decimal type in Go (`shopspring/decimal` or pgx's `pgtype.Numeric`), never `float64`.

## Security

Queries are parameterised by construction. A CI check fails if a query on a tenant table has no `tenant_id` predicate, with an explicit allowlist for platform queries.

## Performance

No ORM overhead. Query plans can be reviewed directly (`prompts/11`).

## Revisit when

sqlc stops being maintained, or dynamic query needs outgrow the reviewed builder.
