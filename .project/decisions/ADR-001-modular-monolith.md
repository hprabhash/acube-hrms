# ADR-001: Go modular monolith

- **Date:** 2026-12-05
- **Status:** Proposed (Prompt 03, awaiting the project owner's approval at the architecture gate)
- **Deciders:** Project owner

## Context

ACUBE HRMS has about 15 business modules, one small team, manual approval of each module slice, and no measured load. `prompts/00` and `prompts/03` ask for a Go modular monolith and forbid microservices without measured need. The modules share transactions (an approval decision changes leave balances in the same commit), and tenant isolation must be enforced in one place.

## Options

1. **Modular monolith:** one Go module and one deployable binary with strict internal module boundaries. A worker runs from the same binary.
2. **Microservices:** one service per module.
3. **Layered monolith without module boundaries.**

## Decision

Option 1. The API lives in `apps/api` as one Go module. Each business module is a package under `apps/api/internal/modules/<name>` with four layers (transport, application, domain, store). Modules talk to each other only through the exported application interfaces of another module, never its store or domain internals. The binary has two commands: `api` (HTTP) and `worker` (background jobs). Boundaries are in [MODULE_BOUNDARIES.md](../../docs/architecture/MODULE_BOUNDARIES.md).

## Rationale

- One transaction can span modules, which keeps approvals, balances and audit records consistent without distributed transactions.
- One place enforces tenant isolation, authorization and audit.
- Cheap to run and to test. Module boundaries keep a later split possible.

## Consequences

- Import rules must be enforced by tooling, not goodwill: a lint rule (`depguard` in golangci-lint) or an architecture test fails the build on a forbidden import or a cycle.
- A bad deploy affects every module. Mitigated by tests, staged rollout and quick rollback (ADR-012).
- Modules scale together. Acceptable at the expected size.

## Security

A single process holds every module's data access, so a flaw in one module could reach others. Mitigated by tenant-scoped queries, row-level security (ADR-008) and least-privilege database roles.

## Performance

In-process calls, no network hops between modules. The worker runs as a separate process, so long jobs do not slow requests.

## Revisit when

A module needs independent scaling or release cadence that is measured, not predicted; or the team grows past what one codebase supports.
