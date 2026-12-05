# ADR-003: PostgreSQL version and hosting

- **Date:** 2026-12-05
- **Status:** Accepted by the project owner, 2026-12-05
- **Deciders:** Project owner

## Amendment, 2026-12-05

The project owner decided that development uses **PostgreSQL 19** (19.0) installed on the local machine, without Docker. The schema therefore targets 19 from the start. Production must also run 19, so the chosen managed host must support PostgreSQL 19 before go-live; this is now a requirement on `BR-INFRA-001`. CI installs PostgreSQL 19 on the build machine instead of using containers. The original text is kept below.

## Context

Supported PostgreSQL majors on 2026-12-05 are 15 to 19 ([versioning policy](https://www.postgresql.org/support/versioning/)): 19.0 was released on 2026-11-19 and 18.7 is the latest 18.x. Managed services usually offer a new major some weeks or months after release. Whether data must stay in India is an open legal question (`BR-DATA-001`). No paid service may be provisioned without the owner's approval.

## Options

1. **PostgreSQL 19** now.
2. **PostgreSQL 18**, moving to 19 once 19.1 or later is out and the chosen host supports it.
3. Self-managed PostgreSQL on a virtual machine, or a managed service (AWS RDS or Aurora, Google Cloud SQL, Azure Database, Neon, Supabase).

## Decision

- **Version:** develop and test on **PostgreSQL 18** (18.7). Plan to adopt 19 before the first production release if 19.1 or later is available on the chosen host. Use no feature that exists only in 19 until then.
- **Hosting:** a **managed PostgreSQL service** with automated backups, point-in-time recovery and encryption at rest. The provider and region are **not decided**: they need the owner's approval because they cost money, and the region depends on `BR-DATA-001`. The proposed default is AWS RDS for PostgreSQL in the Mumbai region (`ap-south-1`), which fits ADR-010 and ADR-012.
- **Local and CI:** the official `postgres:18` container image.

## Rationale

18 is mature and broadly hosted; 19 is two weeks old. Managed hosting gives the recovery targets in the non-functional requirements (RPO 15 minutes, RTO 4 hours) without a database administrator.

## Consequences

One major upgrade (18 to 19) is planned early, while data is small. Migrations must be tested on the exact major used in production.

## Security

TLS required for every connection. Separate database roles: a migration owner, an application role without `BYPASSRLS` and without table ownership, and a read-only reporting role. Credentials come from a secrets manager, never from files in the repository.

## Performance

Connection pooling in the application (pgx pool). Revisit an external pooler only if connection counts grow.

## Revisit when

PostgreSQL 19.1 ships on the chosen host; or `BR-DATA-001` decides data residency; or the owner picks a provider.
