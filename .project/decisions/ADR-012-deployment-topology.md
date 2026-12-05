# ADR-012: Deployment topology

- **Date:** 2026-12-05
- **Status:** Accepted by the project owner, 2026-12-05
- **Deciders:** Project owner

## Amendment, 2026-12-05

The project owner decided that local development runs **without Docker**: PostgreSQL 19 installed natively ([LOCAL_DATABASE.md](../../docs/development/LOCAL_DATABASE.md)), with the Go API and Next.js run directly. Whether hosted environments use container images is not yet decided and stays with `BR-INFRA-001`; the single Go binary and the Next.js standalone build also run without containers. The original text is kept below.

## Context

Nothing is deployed and no paid service may be provisioned without the owner's approval (`prompts/00`). Data residency is undecided (`BR-DATA-001`). The product has a Next.js web app, a Go API, a worker, PostgreSQL, file storage and an email provider.

## Options

1. **Containers on a managed container service** (for example AWS ECS on Fargate) with managed PostgreSQL and S3, in one region.
2. **One virtual machine** running everything with Docker Compose.
3. **Next.js on Vercel**, API and database on AWS.
4. **Kubernetes.**

## Decision

- **Build:** every runtime is a container image: `web` (Next.js standalone output), `api` and `worker` (one Go image, two commands). Images are built once in CI and promoted between environments.
- **Environments:** local (Docker Compose with PostgreSQL), CI (service containers), staging, production.
- **Proposed hosting:** option 1, on AWS in Mumbai (`ap-south-1`), with RDS for PostgreSQL, S3 and SES. **This needs the owner's approval** for cost and for region (`BR-DATA-001`). Option 2 is the low-cost fallback for staging or a pilot.
- **Not Kubernetes**, which is not justified at this size.

Details are in [DEPLOYMENT_TOPOLOGY.md](../../docs/architecture/DEPLOYMENT_TOPOLOGY.md).

## Rationale

Containers keep the choice of host open. One region keeps latency low for users in India and keeps data in one place.

## Consequences

- Rollback means redeploying the previous image. Database changes follow expand and contract (ADR-005), so the previous image still works.
- Prompt 13 writes the runbooks and the release process.

## Security

Only the web app and the load balancer are public. The API, worker and database are on private networks. Secrets come from a secrets manager. TLS everywhere.

## Performance

The web and API scale horizontally; the worker scales separately.

## Revisit when

The owner chooses a provider; `BR-DATA-001` is decided; or load requires more than one region.
