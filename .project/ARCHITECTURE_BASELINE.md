# Architecture Baseline

- **Date:** 2026-12-05
- **Status:** Accepted by the project owner, 2026-12-05
- **Versions checked:** 2026-12-05. Sources are in [technology-baseline.md](technology-baseline.md).

## Summary

A Go modular monolith (API and worker from one binary) with PostgreSQL, behind a Next.js App Router web app, in the existing pnpm and Turborepo monorepo. Shared-schema multi-tenancy with `tenant_id`, composite keys and row-level security. Server-side sessions with same-origin cookies. Contract-first OpenAPI 3.1. PostgreSQL-backed job queue. S3 file storage. OpenTelemetry. Local development without Docker; hosting to be approved.

## Stack

| Area                 | Choice                                                                                     | Version on 2026-12-05                              | ADR              |
| -------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------- | ---------------- |
| Backend language     | Go                                                                                         | 1.27.4                                             | ADR-001, ADR-013 |
| HTTP router          | Chi                                                                                        | v5.5.0                                             | ADR-002          |
| Database             | PostgreSQL                                                                                 | 19.0, local and target (owner decision 2026-12-05) | ADR-003          |
| Driver and queries   | pgx, sqlc                                                                                  | v5.11.0, v1.31.1                                   | ADR-004          |
| Migrations           | goose                                                                                      | v3.30.2                                            | ADR-005          |
| API contract         | OpenAPI 3.1; oapi-codegen; openapi-typescript; openapi-fetch; Redocly CLI; oasdiff         | —; v2.9.0; 7.13.0; 0.17.0; 2.87.0; v1.42.0         | ADR-006          |
| Google sign-in       | coreos/go-oidc, golang.org/x/oauth2                                                        | v3.22.0                                            | ADR-007          |
| Password hashing     | Argon2id, `golang.org/x/crypto`                                                            | —                                                  | ADR-007          |
| Queue                | River                                                                                      | v0.51.2                                            | ADR-009          |
| File storage         | AWS SDK for Go v2 (S3)                                                                     | release-2026-12-04                                 | ADR-010          |
| Observability        | OpenTelemetry Go, `log/slog`                                                               | v1.48.0                                            | ADR-011          |
| Go linting           | golangci-lint                                                                              | v2.15.0                                            | ADR-001          |
| Go integration tests | Native PostgreSQL 19, a fresh database per test run (no Docker, owner decision 2026-12-05) | —                                                  | Prompt 10        |
| Web                  | Next.js, React, TypeScript                                                                 | 16.4.6, 19.2.8, 7.0.2                              | Existing         |
| Web tests            | Vitest, Playwright                                                                         | 5.1.2, 1.65.2                                      | Prompt 10        |
| Monorepo             | pnpm, Turborepo                                                                            | 11.25.0, 2.11.13                                   | ADR-013          |

Versions are pinned when each tool is first added (Prompts 04 to 10), after a fresh check.

## Architecture documents

- [System overview](../docs/architecture/SYSTEM_OVERVIEW.md)
- [Module boundaries](../docs/architecture/MODULE_BOUNDARIES.md)
- [Data flows](../docs/architecture/DATA_FLOWS.md)
- [Security boundaries](../docs/architecture/SECURITY_BOUNDARIES.md)
- [Deployment topology](../docs/architecture/DEPLOYMENT_TOPOLOGY.md)
- [Decision records](decisions/README.md)

## Decisions needed from the owner

1. Approve the ADRs, or name the ones to change.
2. The remaining security values under `BR-SEC-001`: the proposals are in ADR-007.
3. Hosting provider, region and budget (`BR-INFRA-001`), with data residency (`BR-DATA-001`).
4. Email provider account and sending domain.

## Known risks

- oapi-codegen's OpenAPI 3.1 support is new (ADR-006). Prompt 05 proves it first.
- River is pre-1.0 (ADR-009). Wrapped behind `JobQueue`.
- PostgreSQL 19 is new; the chosen host must support it before go-live (ADR-003 amendment).
- Row-level security needs a transaction per request (ADR-008). Prompt 11 measures the cost.
