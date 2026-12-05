# Architecture Decision Records

All records are **Proposed** (Prompt 03, 2026-12-05) until the project owner approves them at the architecture gate. Business-rule decisions are in [BUSINESS_RULE_DECISIONS.md](../BUSINESS_RULE_DECISIONS.md), not here.

| ADR                                                  | Decision                                                                                      | Status   |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------- | -------- |
| [ADR-001](ADR-001-modular-monolith.md)               | Go modular monolith; API and worker from one binary                                           | Proposed |
| [ADR-002](ADR-002-http-router.md)                    | Chi v5 router on `net/http`                                                                   | Proposed |
| [ADR-003](ADR-003-postgresql-version-and-hosting.md) | PostgreSQL 18 now, 19 before production; managed hosting, provider to be approved             | Proposed |
| [ADR-004](ADR-004-pgx-and-sqlc.md)                   | pgx v5 and sqlc                                                                               | Proposed |
| [ADR-005](ADR-005-migrations.md)                     | goose SQL migrations, expand and contract                                                     | Proposed |
| [ADR-006](ADR-006-api-contract-and-codegen.md)       | OpenAPI 3.1 contract first; oapi-codegen, openapi-typescript, openapi-fetch, Redocly, oasdiff | Proposed |
| [ADR-007](ADR-007-authentication-and-sessions.md)    | Server-side sessions, same-origin cookies, Argon2id, Google OIDC with PKCE, TOTP              | Proposed |
| [ADR-008](ADR-008-rbac-and-tenant-isolation.md)      | Shared schema, `tenant_id`, composite keys, row-level security; permission codes with scopes  | Proposed |
| [ADR-009](ADR-009-queue-and-background-jobs.md)      | River (PostgreSQL-backed queue), no Redis                                                     | Proposed |
| [ADR-010](ADR-010-object-storage.md)                 | S3 behind `ObjectStorage`, filesystem adapter for tests                                       | Proposed |
| [ADR-011](ADR-011-observability.md)                  | OpenTelemetry and `slog`, backend chosen later                                                | Proposed |
| [ADR-012](ADR-012-deployment-topology.md)            | Containers; proposed AWS Mumbai, needs approval                                               | Proposed |
| [ADR-013](ADR-013-monorepo-orchestration.md)         | Keep pnpm and Turborepo; Go tasks through `apps/api/package.json`                             | Proposed |

Each record has context, options, decision, rationale, consequences, security, performance and a revisit trigger.
